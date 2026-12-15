import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { previewProposal } from '../src/core/preview-recipe.ts';
import { portInUse, Previews } from '../src/core/previews.ts';
import { type Snapshot, snapshot, strayServers, sweepStrays } from '../src/system/processes.ts';
import { setup, waitFor } from './helpers.ts';

const freePort = () => new Promise<number>((done) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => done(p)); });
});

/** Um servidor de site mínimo, que escuta na porta da variável PORT, como o `npm start` da barbearia. */
const SERVER_JS = `require('node:http').createServer((q, r) => r.end('ola da previa'))
  .listen(process.env.PORT, () => console.log('pronto na porta ' + process.env.PORT));`;
const node = `"${process.execPath}"`;

test('receita: confere a pasta, guarda e tira', async (t) => {
  const s = setup(); t.after(s.cleanup);
  mkdirSync(join(s.ws.path, 'site'));
  assert.equal((await s.call('GET', '/workspaces')).body[0].preview, null);

  const ok = await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { dir: '.\\site\\', command: ' npm start ', port: 3000 } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.preview, { dir: 'site', command: 'npm start', port: 3000 });
  // Caminho completo dentro do projeto vira relativo.
  const abs = await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { dir: join(s.ws.path, 'site'), port: 3001 } });
  assert.deepEqual(abs.body.preview, { dir: 'site', command: '', port: 3001 });

  const outside = await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { dir: '..', port: 3000 } });
  assert.equal(outside.status, 400);
  assert.match(outside.body.error.message, /fora do projeto/);
  assert.equal((await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { dir: 'nao-existe', port: 3000 } })).status, 400);
  assert.equal((await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { port: 80 } })).status, 400);

  const off = await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: null });
  assert.equal(off.body.preview, null);
  // Mexer em outra coisa não apaga a receita.
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { port: 4400 } });
  assert.deepEqual((await s.call('PATCH', `/workspaces/${s.ws.id}`, { name: 'renomeado' })).body.preview, { dir: '', command: '', port: 4400 });
});

test('receita proposta pelo etnaD: tolerante, e some quando não tem conserto', (t) => {
  const s = setup(); t.after(s.cleanup);
  mkdirSync(join(s.ws.path, 'barbearia'));
  assert.deepEqual(previewProposal({ dir: 'barbearia', command: 'npm start', port: '3000' }, s.ws.path), { dir: 'barbearia', command: 'npm start', port: 3000 });
  assert.deepEqual(previewProposal({ port: 8080.4 }, s.ws.path), { dir: '', command: '', port: 8080 });
  assert.equal(previewProposal({ command: 'npm start' }, s.ws.path), null);
  assert.equal(previewProposal({ dir: '../fora', port: 3000 }, s.ws.path), null);
  assert.equal(previewProposal({ dir: 'nao-existe', port: 3000 }, s.ws.path), null);
  assert.equal(previewProposal('abra no navegador', s.ws.path), null);
});

test('prévia estática: serve a pasta, não sai dela e para', async (t) => {
  const s = setup(); t.after(s.cleanup);
  const site = join(s.ws.path, 'orbita');
  mkdirSync(join(site, 'css'), { recursive: true });
  writeFileSync(join(site, 'index.html'), '<h1>Órbita</h1>');
  writeFileSync(join(site, 'css', 'index.html'), 'sub');
  writeFileSync(join(s.ws.path, 'segredo.txt'), 'não');
  const port = await freePort();
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { dir: 'orbita', port } });

  assert.equal((await s.call('GET', '/preview')).body.state, 'stopped');
  await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  const up = await waitFor(() => { const st = s.shack.previews.status(); return st.state === 'running' ? st : null; }, 'a prévia no ar', 10_000);
  assert.equal(up.url, `http://localhost:${port}/`);
  assert.ok(up.stopsAt);

  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(await res.text(), '<h1>Órbita</h1>');
  assert.match(res.headers.get('content-type') ?? '', /text\/html; charset=utf-8/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`http://127.0.0.1:${port}/..%2fsegredo.txt`)).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${port}/nada.css`)).status, 404);
  const dir = await fetch(`http://127.0.0.1:${port}/css`, { redirect: 'manual' });
  assert.equal(dir.status, 301);
  assert.equal(dir.headers.get('location'), '/css/');

  const events = s.shack.bus.list({ since: 0, limit: 100 }).filter((e) => e.type === 'preview.changed').map((e) => (e.data as { state: string }).state);
  assert.deepEqual(events.slice(0, 2), ['starting', 'running']);

  const stopped = await s.call('DELETE', '/preview');
  assert.equal(stopped.body.state, 'stopped');
  assert.equal(await portInUse(port), false);

  // Desligar a Shack com a prévia no ar fecha a porta também.
  await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  await waitFor(() => s.shack.previews.status().state === 'running', 'a prévia no ar de novo', 10_000);
  s.shack.previews.close();
  await waitFor(async () => !(await portInUse(port)), 'a porta fechada ao desligar', 5000);
});

test('prévia com comando: sobe com PORT, guarda o log e encerra o servidor no Parar', async (t) => {
  const s = setup(); t.after(s.cleanup);
  writeFileSync(join(s.ws.path, 'server.js'), SERVER_JS);
  const port = await freePort();
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { command: `${node} server.js`, port } });

  const first = await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  assert.equal(first.body.state, 'starting');
  await waitFor(() => s.shack.previews.status().state === 'running', 'o servidor no ar', 15_000);
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), 'ola da previa');
  await waitFor(() => s.shack.previews.status().log.some((l) => l.includes(`pronto na porta ${port}`)), 'o log do servidor');
  assert.equal(s.shack.previews.pids().length, 1);

  // Abrir de novo com a prévia no ar só renova o prazo.
  const again = await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  assert.equal(again.body.state, 'running');

  await s.call('DELETE', '/preview');
  await waitFor(async () => !(await portInUse(port)), 'a porta livre', 10_000);
  assert.deepEqual(s.shack.previews.pids(), []);
});

test('prévia com comando que falha, porta ocupada e receita que muda', async (t) => {
  const s = setup(); t.after(s.cleanup);
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { command: `${node} -e "console.error('faltou o banco'); process.exit(3)"`, port: await freePort() } });
  await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  const failed = await waitFor(() => { const st = s.shack.previews.status(); return st.state === 'failed' ? st : null; }, 'a falha', 10_000);
  assert.match(failed.message ?? '', /código 3/);
  assert.ok(failed.log.includes('faltou o banco'));

  // Porta já em uso por outro programa: avisa em vez de subir outra cópia.
  const busy = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => busy.once('listening', r));
  t.after(() => { busy.close(); });
  const port = (busy.address() as AddressInfo).port;
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { port } });
  const taken = await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  assert.equal(taken.body.state, 'failed');
  assert.match(taken.body.message, new RegExp(`porta ${port} já está em uso`));

  // A receita mudou com a prévia no ar: ela para.
  writeFileSync(join(s.ws.path, 'index.html'), 'oi');
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { port: await freePort() } });
  await s.call('POST', `/workspaces/${s.ws.id}/preview`);
  await waitFor(() => s.shack.previews.status().state === 'running', 'a prévia no ar', 10_000);
  await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: { port: await freePort() } });
  assert.equal(s.shack.previews.status().state, 'stopped');
  assert.match(s.shack.previews.status().message ?? '', /receita mudou/);

  const none = await s.call('PATCH', `/workspaces/${s.ws.id}`, { preview: null });
  assert.equal(none.status, 200);
  assert.equal((await s.call('POST', `/workspaces/${s.ws.id}/preview`)).status, 400);
});

test('prévia para sozinha sem uso, e a sobra de uma queda sai na partida', async (t) => {
  const s = setup(); t.after(s.cleanup);
  writeFileSync(join(s.ws.path, 'index.html'), 'oi');
  mkdirSync(join(s.dir, 'tmp'), { recursive: true });
  const stateFile = join(s.dir, 'tmp', 'preview.json');
  const p = new Previews({ bus: s.shack.bus, env: () => ({ ...process.env }), stateFile, limits: { idleMs: 150 } });
  t.after(() => p.close());
  const ws = s.shack.workspaces.update(s.ws.id, { preview: { dir: '', command: '', port: await freePort() } });
  await p.start(ws);
  await waitFor(() => p.status().state === 'running', 'a prévia no ar', 10_000);
  const idle = await waitFor(() => { const st = p.status(); return st.state === 'stopped' ? st : null; }, 'a parada por falta de uso', 5000);
  assert.match(idle.message ?? '', /sem abrir/);

  // Um servidor órfão, como o que fica quando o --watch reinicia a Shack no meio de uma prévia.
  const port = await freePort();
  const orphan = spawn(process.execPath, ['-e', SERVER_JS], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore', windowsHide: true });
  t.after(() => { try { orphan.kill(); } catch { /* já saiu */ } });
  await waitFor(() => portInUse(port), 'o órfão no ar', 10_000);
  const startedAt = Date.now();
  const look = (createdAt: number) => async (): Promise<Snapshot> => ({ listeners: [], processes: [{ pid: orphan.pid!, ppid: 1, name: 'node.exe', exe: null, createdAt }] });

  // pid reaproveitado (o processo nasceu em outra hora): fica.
  writeFileSync(stateFile, JSON.stringify({ pid: orphan.pid, port, startedAt }));
  const wrong = new Previews({ bus: s.shack.bus, env: () => ({}), stateFile, look: look(startedAt - 3_600_000) });
  assert.equal(await wrong.cleanupLeftover(), false);
  assert.equal(await portInUse(port), true);

  writeFileSync(stateFile, JSON.stringify({ pid: orphan.pid, port, startedAt }));
  const right = new Previews({ bus: s.shack.bus, env: () => ({}), stateFile, look: look(startedAt + 200) });
  assert.equal(await right.cleanupLeftover(), true);
  await waitFor(async () => !(await portInUse(port)), 'o órfão encerrado', 10_000);
  assert.equal(await right.cleanupLeftover(), false);
});

test('servidores que a tarefa deixou rodando: só os dela', () => {
  const since = 1_000_000;
  const P = (pid: number, ppid: number, name: string, createdAt: number, exe: string | null = null) => ({ pid, ppid, name, exe, createdAt });
  const snap: Snapshot = {
    processes: [
      P(1, 0, 'explorer.exe', 10),
      P(2, 1, 'WindowsTerminal.exe', 20),
      P(3, 2, 'pwsh.exe', 30),
      P(100, 3, 'node.exe', 40), // a própria Shack, aberta no seu terminal
      // Bash em segundo plano do Claude Code: o Claude Code (pid 200) já fechou no fim da tarefa.
      P(201, 200, 'bash.exe', since + 10),
      P(202, 201, 'node.exe', since + 20),
      // Start-Process: o PowerShell que abriu já saiu.
      P(301, 300, 'python.exe', since + 30),
      // Seu servidor, aberto no seu terminal durante a tarefa: tem dono vivo de antes.
      P(401, 3, 'cmd.exe', since + 40),
      P(402, 401, 'node.exe', since + 50),
      // A prévia da Shack: desce dela pelo processo guardado.
      P(501, 100, 'cmd.exe', since + 60),
      P(502, 501, 'node.exe', since + 70),
      // Ainda pendurado na Shack por outro caminho (o Claude Code não fechou a tempo): é da tarefa.
      P(601, 100, 'claude.exe', since + 5),
      P(602, 601, 'node.exe', since + 80),
      // Programa que não é servidor de site, órfão: fica.
      P(701, 700, 'Steam.exe', since + 90),
      // Binário compilado dentro do projeto conta.
      P(801, 800, 'api.exe', since + 95, 'C:\\proj\\target\\api.exe'),
      // Servidor de antes da tarefa: fica.
      P(901, 900, 'node.exe', since - 5),
      // pid do pai reaproveitado por um processo mais novo que o filho: conta como pai morto.
      P(1001, 1002, 'node.exe', since + 100),
      P(1002, 3, 'notepad.exe', since + 200),
    ],
    listeners: [
      { port: 4321, pid: 100 }, { port: 3000, pid: 202 }, { port: 3001, pid: 202 }, { port: 5000, pid: 301 }, { port: 5173, pid: 402 },
      { port: 4400, pid: 502 }, { port: 3100, pid: 602 }, { port: 27060, pid: 701 }, { port: 8080, pid: 801 }, { port: 9000, pid: 901 },
      { port: 3200, pid: 1001 },
    ],
  };
  const found = strayServers(snap, { since, until: since + 1000, root: 'C:\\proj', self: 100, keep: new Set([501]) });
  assert.deepEqual(found.map((x) => [x.pid, x.ports]).sort((a, b) => Number(a[0]) - Number(b[0])), [
    [202, [3000, 3001]], [301, [5000]], [602, [3100]], [801, [8080]], [1001, [3200]],
  ]);
});

test('limpeza: encerra o que achou, e fora do Windows não mexe em nada', async () => {
  const killed: number[] = [];
  const look = async (): Promise<Snapshot> => ({ processes: [{ pid: 9, ppid: 8, name: 'node.exe', exe: null, createdAt: 50 }], listeners: [{ port: 3000, pid: 9 }] });
  const out = await sweepStrays({ since: 10, root: 'C:\\proj', self: 1, keep: new Set() }, look, async (pid) => { killed.push(pid); });
  assert.deepEqual(out, [{ pid: 9, name: 'node.exe', ports: [3000] }]);
  assert.deepEqual(killed, [9]);
  assert.equal(await sweepStrays({ since: 10, root: 'C:\\proj', self: 1, keep: new Set() }, async () => null, async () => { throw new Error('não'); }), null);
});

test('limpeza de verdade no Windows: o servidor órfão de um shell que já saiu é encerrado', { skip: process.platform !== 'win32' && 'só no Windows' }, async (t) => {
  const s = setup(); t.after(s.cleanup);
  writeFileSync(join(s.ws.path, 'server.js'), SERVER_JS);
  const port = await freePort();
  const since = Date.now();
  // Como o Start-Process do etnaD: o cmd abre o servidor e sai, e o servidor fica sem pai.
  const shell = spawn(`start "" /b ${node} server.js`, { cwd: s.ws.path, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(port) } });
  await new Promise((r) => shell.once('exit', r));
  await waitFor(() => portInUse(port), 'o servidor órfão no ar', 10_000);
  const stopped = await sweepStrays({ since, root: s.ws.path, self: process.pid, keep: new Set() });
  assert.ok(stopped?.some((x) => x.ports.includes(port) && /^node/i.test(x.name)), `não achou o servidor: ${JSON.stringify(stopped)}`);
  await waitFor(async () => !(await portInUse(port)), 'a porta livre', 10_000);
});

test('foto dos processos no Windows: acha a própria porta', { skip: process.platform !== 'win32' && 'só no Windows' }, async (t) => {
  const srv = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  t.after(() => { srv.close(); });
  const port = (srv.address() as AddressInfo).port;
  const snap = await snapshot();
  assert.ok(snap, 'a consulta ao PowerShell falhou');
  assert.ok(snap.listeners.some((l) => l.port === port && l.pid === process.pid));
  const me = snap.processes.find((p) => p.pid === process.pid);
  assert.ok(me && me.createdAt > 0 && me.createdAt <= Date.now());
  assert.ok(snap.processes.some((p) => p.pid === me.ppid));
});
