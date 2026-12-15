/* Prévia no PC: a Shack sobe o site de um projeto, abre no navegador e é a dona do processo. */
import { type ChildProcess, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { dirname, extname, join, resolve } from 'node:path';
import type { PreviewRecipe, PreviewStatus, Workspace } from '@shack/shared';
import { isInside } from '../agents/guard.ts';
import { badRequest } from '../errors.ts';
import { killTree, killTreeSync, type Snapshot, snapshot } from '../system/processes.ts';
import type { EventBus } from './events.ts';
import { recipeDir } from './preview-recipe.ts';

export const PREVIEW_LIMITS = {
  /** Quanto o comando tem para abrir a porta. Um `npm start` com build pode demorar. */
  startMs: 90_000,
  /** Sem ninguém abrir, a prévia para sozinha. Cada "Abrir" renova. */
  idleMs: 60 * 60_000,
  logLines: 60,
};

const STOPPED: PreviewStatus = { workspaceId: null, state: 'stopped', url: null, recipe: null, startedAt: null, stopsAt: null, message: null, log: [] };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
};

/** Alguém atende na porta? Testa IPv4 e IPv6: o Vite, por exemplo, pode escutar só em ::1. */
export async function portInUse(port: number): Promise<boolean> {
  const probe = (host: string) => new Promise<boolean>((done) => {
    const s = connect({ host, port });
    const end = (v: boolean) => { s.destroy(); done(v); };
    s.setTimeout(500, () => end(false));
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
  return (await Promise.all([probe('127.0.0.1'), probe('::1')])).some(Boolean);
}

/** Site estático: só arquivos da pasta, sem listar pastas e sem cache, para o recarregar mostrar a mudança. */
function staticSite(root: string): Server {
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); } catch { res.writeHead(400).end(); return; }
    let file = resolve(root, `.${path}`);
    if (!isInside(root, file)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) {
      // Sem a barra no fim, os links relativos do index.html apontariam para a pasta de cima.
      if (!path.endsWith('/')) { res.writeHead(301, { location: `${encodeURI(path)}/` }).end(); return; }
      file = join(file, 'index.html');
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`Não encontrei ${path} na pasta do site.`);
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).pipe(res);
  });
}

/** O que fica em disco enquanto um comando roda, para achar a sobra se a Shack cair (o `--watch` reinicia sem avisar). */
type Leftover = { pid: number; port: number; startedAt: number };

export type PreviewsDeps = {
  bus: EventBus;
  /** O ambiente sem as variáveis que gerariam cobrança. */
  env: () => Record<string, string | undefined>;
  stateFile: string;
  clock?: () => Date;
  limits?: Partial<typeof PREVIEW_LIMITS>;
  /** Os testes trocam a consulta de processos. */
  look?: () => Promise<Snapshot | null>;
};

/** Uma prévia por vez. A Shack sobe, avisa pelo evento `preview.changed`, para sozinha e encerra tudo ao desligar. */
export class Previews {
  #d: PreviewsDeps;
  #limits: typeof PREVIEW_LIMITS;
  #status: PreviewStatus = STOPPED;
  #child: ChildProcess | null = null;
  #site: Server | null = null;
  #timer: NodeJS.Timeout | null = null;
  /** Cada subida ganha um número; aviso de uma subida antiga (o processo que saiu depois do Parar) é ignorado. */
  #run = 0;

  constructor(d: PreviewsDeps) {
    this.#d = d;
    this.#limits = { ...PREVIEW_LIMITS, ...d.limits };
  }

  status(): PreviewStatus {
    return this.#status;
  }

  /** O processo da prévia, que a limpeza do fim de tarefa não pode encerrar. */
  pids(): number[] {
    return this.#child?.pid ? [this.#child.pid] : [];
  }

  /**
   * Sobe a prévia do projeto e devolve "subindo"; o resto chega pelo evento. Se ela já está no ar com a mesma receita,
   * só renova o prazo. Outra prévia no ar é fechada antes.
   */
  async start(ws: Workspace): Promise<PreviewStatus> {
    const recipe = ws.preview;
    if (!recipe) throw badRequest('Este projeto não tem receita de prévia.');
    const cur = this.#status;
    const same = cur.workspaceId === ws.id && cur.recipe && cur.recipe.dir === recipe.dir && cur.recipe.command === recipe.command && cur.recipe.port === recipe.port;
    if (same && (cur.state === 'running' || cur.state === 'starting')) {
      if (cur.state === 'running') this.#arm();
      return this.#status;
    }
    await this.stop();
    const run = ++this.#run;
    const dir = recipeDir(ws.path, recipe.dir);
    const base = { ...STOPPED, workspaceId: ws.id, recipe, url: `http://localhost:${recipe.port}/` };
    if (!dir || !existsSync(dir.abs)) return this.#set({ ...base, state: 'failed', message: `A pasta "${recipe.dir || '.'}" não existe mais no projeto.` });
    if (await portInUse(recipe.port)) {
      return this.#set({ ...base, state: 'failed', message: `A porta ${recipe.port} já está em uso por outro programa. Feche-o ou troque a porta na receita.` });
    }
    if (run !== this.#run) return this.#status;
    this.#set({ ...base, state: 'starting', startedAt: this.#now().toISOString() });
    if (recipe.command) this.#spawn(run, dir.abs, recipe);
    else this.#serve(run, dir.abs, recipe);
    return this.#status;
  }

  /** Para a prévia, com o motivo que aparece no cartão. */
  async stop(message: string | null = null): Promise<PreviewStatus> {
    const child = this.#child;
    const site = this.#site;
    const had = this.#status.state !== 'stopped';
    this.#halt();
    if (child?.pid) await killTree(child.pid);
    if (site) await new Promise<void>((done) => { site.close(() => done()); site.closeAllConnections(); });
    this.#forget();
    if (!had) return this.#status;
    const { workspaceId, recipe } = this.#status;
    return this.#set({ ...STOPPED, workspaceId, recipe, message, log: this.#status.log });
  }

  /** Ao desligar a Shack: encerra sem esperar. */
  close(): void {
    const child = this.#child;
    const site = this.#site;
    this.#halt();
    site?.close();
    site?.closeAllConnections();
    if (child?.pid) killTreeSync(child.pid);
    this.#forget();
  }

  /**
   * Na partida: se a Shack caiu com uma prévia no ar, o servidor dela ficou órfão segurando a porta.
   * Só encerra se o pid ainda for o mesmo processo (nascido na hora da subida): o Windows reaproveita pids.
   */
  async cleanupLeftover(): Promise<boolean> {
    let left: Leftover;
    try { left = JSON.parse(readFileSync(this.#d.stateFile, 'utf8')) as Leftover; } catch { return false; }
    this.#forget();
    const snap = await (this.#d.look ?? snapshot)();
    const p = snap?.processes.find((x) => x.pid === left.pid);
    if (!p || Math.abs(p.createdAt - left.startedAt) > 10_000) return false;
    await killTree(left.pid);
    return true;
  }

  #spawn(run: number, cwd: string, recipe: PreviewRecipe): void {
    const env = { ...this.#d.env(), PORT: String(recipe.port), BROWSER: 'none' };
    let child: ChildProcess;
    try {
      // No Windows, o shell é o cmd: "npm start" precisa dele. Fora, um grupo próprio, para encerrar os filhos juntos.
      child = spawn(recipe.command, { cwd, env, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      this.#fail(run, `Não consegui rodar o comando: ${(err as Error).message}`);
      return;
    }
    this.#child = child;
    if (child.pid) this.#remember({ pid: child.pid, port: recipe.port, startedAt: Date.now() });
    const onData = (chunk: Buffer) => { if (run === this.#run) this.#log(chunk.toString('utf8')); };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('error', (err) => this.#fail(run, `Não consegui rodar o comando: ${err.message}`));
    child.once('exit', (code) => {
      if (run !== this.#run) return;
      const was = this.#status.state;
      this.#child = null;
      this.#forget();
      this.#fail(run, was === 'running'
        ? `O servidor parou sozinho (código ${code ?? '?'}). Veja o fim do log.`
        : `O comando terminou (código ${code ?? '?'}) antes de abrir a porta ${recipe.port}. Veja o fim do log.`);
    });
    void this.#waitPort(run, recipe.port);
  }

  #serve(run: number, root: string, recipe: PreviewRecipe): void {
    const site = staticSite(root);
    this.#site = site;
    site.once('error', (err: NodeJS.ErrnoException) => {
      this.#site = null;
      this.#fail(run, err.code === 'EADDRINUSE' ? `A porta ${recipe.port} já está em uso por outro programa.` : `Não consegui servir a pasta: ${err.message}`);
    });
    site.listen(recipe.port, '127.0.0.1', () => {
      if (run !== this.#run) return;
      this.#log(`Servindo ${root} como site estático.`);
      this.#up();
    });
  }

  async #waitPort(run: number, port: number): Promise<void> {
    const until = Date.now() + this.#limits.startMs;
    while (run === this.#run && this.#status.state === 'starting') {
      if (await portInUse(port)) {
        if (run === this.#run && this.#status.state === 'starting') this.#up();
        return;
      }
      if (Date.now() > until) {
        this.#fail(run, `O comando não abriu a porta ${port} em ${Math.round(this.#limits.startMs / 1000)} s. Confira a porta na receita e o fim do log.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  #up(): void {
    this.#set({ ...this.#status, state: 'running', message: null });
    this.#arm();
  }

  /** Renova o prazo: a prévia para sozinha depois de um tempo sem ninguém abrir. */
  #arm(): void {
    if (this.#timer) clearTimeout(this.#timer);
    const ms = this.#limits.idleMs;
    this.#timer = setTimeout(() => { void this.stop(`Parou sozinha depois de ${Math.round(ms / 60_000)} min sem abrir.`); }, ms);
    this.#timer.unref();
    this.#set({ ...this.#status, stopsAt: new Date(this.#now().getTime() + ms).toISOString() });
  }

  #fail(run: number, message: string): void {
    if (run !== this.#run) return;
    const child = this.#child;
    this.#halt();
    if (child?.pid) void killTree(child.pid);
    this.#forget();
    this.#set({ ...this.#status, state: 'failed', stopsAt: null, message });
  }

  /** Esquece a subida atual: os avisos que chegarem dela depois daqui são ignorados. */
  #halt(): void {
    this.#run++;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#child = null;
    this.#site = null;
  }

  #log(text: string): void {
    // Tira as cores do terminal; o log aparece como texto no cartão.
    // eslint-disable-next-line no-control-regex
    const lines = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
    if (lines.length) this.#status = { ...this.#status, log: [...this.#status.log, ...lines].slice(-this.#limits.logLines) };
  }

  #set(next: PreviewStatus): PreviewStatus {
    this.#status = next;
    this.#d.bus.publish('preview.changed', next);
    return next;
  }

  #remember(left: Leftover): void {
    try {
      mkdirSync(dirname(this.#d.stateFile), { recursive: true });
      writeFileSync(this.#d.stateFile, JSON.stringify(left));
    } catch { /* sem o arquivo, só a limpeza depois de uma queda deixa de funcionar */ }
  }

  #forget(): void {
    rmSync(this.#d.stateFile, { force: true });
  }

  #now(): Date {
    return this.#d.clock?.() ?? new Date();
  }
}
