/* Processos e portas abertas da máquina: para encerrar os servidores que uma tarefa deixou rodando. */
import { execFile, spawnSync } from 'node:child_process';
import type { StoppedServer } from '@shack/shared';
import { isInside } from '../agents/guard.ts';

export type ProcInfo = { pid: number; ppid: number; name: string; exe: string | null; createdAt: number };
export type PortOwner = { port: number; pid: number };
export type Snapshot = { processes: ProcInfo[]; listeners: PortOwner[] };

// Uma chamada só ao PowerShell (uns 2 s). O netstat sairia mais rápido, mas escreve "ESCUTANDO" no Windows em português.
const SNAPSHOT_PS = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
$l = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { @{ port = [int]$_.LocalPort; pid = [int]$_.OwningProcess } })
$p = @(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = $_.Name; exe = $_.ExecutablePath; created = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { $null } } })
@{ listeners = $l; processes = $p } | ConvertTo-Json -Depth 3 -Compress`;

type RawSnapshot = { listeners?: Array<{ port: number; pid: number }>; processes?: Array<{ pid: number; ppid: number; name: string | null; exe: string | null; created: string | null }> };

/** Os processos e as portas abertas. Nulo fora do Windows ou se a consulta falhar: aí ninguém é encerrado. */
export function snapshot(): Promise<Snapshot | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SNAPSHOT_PS], { windowsHide: true, timeout: 20_000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => {
      if (err) { done(null); return; }
      try {
        const raw = JSON.parse(stdout) as RawSnapshot;
        done({
          listeners: (raw.listeners ?? []).map((l) => ({ port: l.port, pid: l.pid })),
          processes: (raw.processes ?? []).map((p) => ({
            pid: p.pid, ppid: p.ppid, name: p.name ?? '', exe: p.exe ?? null, createdAt: p.created ? Date.parse(p.created) : 0,
          })),
        });
      } catch { done(null); }
    });
  });
}

/** Encerra o processo e os filhos dele. No Windows, matar só o pai deixa o servidor órfão segurando a porta. */
export function killTree(pid: number): Promise<void> {
  if (process.platform !== 'win32') {
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* já saiu */ } }
    return Promise.resolve();
  }
  return new Promise((done) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }, () => done());
  });
}

/** O mesmo, sem esperar: para o desligamento da Shack, que não espera promessas. */
export function killTreeSync(pid: number): void {
  if (process.platform !== 'win32') {
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* já saiu */ } }
    return;
  }
  spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 });
}

/** Programas que sobem servidor de site. Um executável dentro do projeto (um venv, um binário compilado) também conta. */
const RUNTIMES = /^(node|python\d*(\.\d+)?|pythonw|py|php|php-cgi|ruby|java|javaw|dotnet|deno|bun|uvicorn|gunicorn|flask|hugo)(\.exe)?$/i;

export type StrayRules = {
  /** Começo da tarefa: só conta o que nasceu depois. */
  since: number;
  until: number;
  /** A pasta do projeto. */
  root: string;
  /** A própria Shack: o que desce dela veio do agente. */
  self: number;
  /** Processos que não podem sair (a prévia no ar). */
  keep: Set<number>;
};

/**
 * Os servidores que a tarefa deixou rodando. Para contar, o processo precisa:
 * - escutar numa porta e ter nascido durante a tarefa;
 * - ser um programa de servidor (node, python, php…) ou um executável de dentro do projeto;
 * - não ter dono vivo de antes da tarefa. Sobe pelos pais: se chega num processo vivo mais antigo (o seu terminal,
 *   o VS Code, o `--watch` da própria Shack), é seu e fica. Se a corrente quebra num pai que já morreu (o Claude Code
 *   fechado no fim da tarefa, ou um `Start-Process`), ou se chega à Shack por um caminho que não é a prévia, é da tarefa.
 * Um pid reaproveitado pelo Windows aparece como pai mais novo que o filho, e conta como pai morto.
 */
export function strayServers(snap: Snapshot, r: StrayRules): StoppedServer[] {
  const byPid = new Map(snap.processes.map((p) => [p.pid, p]));
  const owned = (p: ProcInfo): boolean => {
    let cur = p;
    for (let i = 0; i < 64; i++) {
      if (r.keep.has(cur.pid)) return true;
      if (cur.pid === r.self) return false;
      const parent = byPid.get(cur.ppid);
      if (!parent || parent.pid === cur.pid || parent.createdAt > cur.createdAt) return false;
      if (parent.pid !== r.self && parent.createdAt < r.since) return true;
      cur = parent;
    }
    return true;
  };
  const found = new Map<number, StoppedServer>();
  for (const l of snap.listeners) {
    const p = byPid.get(l.pid);
    if (!p || p.pid === r.self || p.createdAt < r.since || p.createdAt > r.until) continue;
    if (!RUNTIMES.test(p.name) && !(p.exe && isInside(r.root, p.exe))) continue;
    if (owned(p)) continue;
    const s = found.get(p.pid) ?? { pid: p.pid, name: p.name, ports: [] };
    if (!s.ports.includes(l.port)) s.ports.push(l.port);
    found.set(p.pid, s);
  }
  return [...found.values()].map((s) => ({ ...s, ports: s.ports.sort((a, b) => a - b) }));
}

/** Acha e encerra os servidores que a tarefa deixou rodando. Nulo quando não deu para olhar (fora do Windows). */
export async function sweepStrays(r: Omit<StrayRules, 'until'>, look: () => Promise<Snapshot | null> = snapshot, kill: (pid: number) => Promise<void> = killTree): Promise<StoppedServer[] | null> {
  const snap = await look();
  if (!snap) return null;
  const strays = strayServers(snap, { ...r, until: Date.now() });
  for (const s of strays) await kill(s.pid);
  return strays;
}
