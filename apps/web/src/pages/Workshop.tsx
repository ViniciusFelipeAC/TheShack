import { type AgentInfo, type Approval, named, type PreviewStatus, type Task, type Workspace } from '@shack/shared';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../live.ts';
import { TASK_STATUS } from '../TaskItem.tsx';
import { NO_PROJECT, type ProjectSummary, summarize, workshopAgents, workshopLine } from '../workshop.ts';
import { ApprovalCard } from './Chat.tsx';
import { ProjectPage } from './WorkshopProject.tsx';
import { AddProject } from './WorkshopSettings.tsx';
import './workshop.css';

// O último projeto aberto volta aberto, como a conversa do chat.
const PROJECT_KEY = 'shack.project';
const stored = (): string | null => { try { return localStorage.getItem(PROJECT_KEY); } catch { return null; } };
const store = (v: string | null) => { try { if (v) localStorage.setItem(PROJECT_KEY, v); else localStorage.removeItem(PROJECT_KEY); } catch { /* sem armazenamento */ } };

type Props = {
  agents: AgentInfo[];
  approvals: Approval[];
  /** Muda a cada evento de tarefa de quem trabalha na Oficina. */
  version: number;
  /** No celular, a gaveta: fechada, mostra só o cabeçalho. */
  open: boolean;
  /** Escondida enquanto a aba Casa está aberta. Fica montada para não perder o pedido que você escrevia. */
  hidden: boolean;
  onOpenChange(open: boolean): void;
  onRespond(id: string, decision: 'approve' | 'deny', answer?: string): void;
  /** Tarefa nova pedida no painel de um agente. Muda o `n` a cada pedido. */
  want: { agentId: string; n: number } | null;
  /** A prévia no ar, de qualquer projeto. */
  preview: PreviewStatus | null;
  onAgent(id: string): void;
};

/** A aba Oficina: os projetos, o que cada um tem rodando e o pedido direto ao etnaD, à Mina e ao Harker. */
export function Workshop(p: Props) {
  const [projects, setProjects] = useState<Workspace[] | null>(null);
  const [recent, setRecent] = useState<Task[] | null>(null);
  const [failed, setFailed] = useState({ projects: false, tasks: false });
  const [openId, setOpenId] = useState<string | null>(stored);
  const [hint, setHint] = useState<string | null>(null);

  const loadProjects = () => api<Workspace[]>('/workspaces')
    .then((w) => { setProjects(w); setFailed((f) => ({ ...f, projects: false })); })
    .catch(() => setFailed((f) => ({ ...f, projects: true })));
  useEffect(() => { void loadProjects(); }, []);

  // As tarefas recentes dão o resumo de cada projeto na lista. Rajadas de eventos viram uma busca só.
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api<{ items: Task[] }>('/tasks?limit=100')
        .then((r) => { if (alive) { setRecent(r.items); setFailed((f) => ({ ...f, tasks: false })); } })
        .catch(() => { if (alive) setFailed((f) => ({ ...f, tasks: true })); });
    }, recent === null ? 0 : 500);
    return () => { alive = false; clearTimeout(timer); };
  }, [p.version]);

  const go = (id: string | null) => { setOpenId(id); store(id); setHint(null); };

  // Projeto que sumiu (removido em outro aparelho) volta para a lista.
  const project = openId && openId !== NO_PROJECT ? projects?.find((w) => w.id === openId) ?? null : null;
  const inPage = openId === NO_PROJECT || project !== null;

  // Pedido vindo do painel de um agente: se ele não cabe na página aberta, a lista pede o projeto.
  useEffect(() => {
    if (!p.want) return;
    const a = p.agents.find((x) => x.id === p.want!.agentId);
    if (!a) return;
    const fits = openId === NO_PROJECT ? a.workspace !== 'required' : project ? a.workspace !== 'none' : false;
    if (fits) { setHint(null); return; }
    if (inPage) { setOpenId(null); store(null); }
    const whose = named(a.name, a.article, 'do');
    setHint(a.workspace === 'required' ? `Escolha o projeto da tarefa ${whose}.` : `Escolha o projeto da tarefa ${whose}, ou "Sem projeto".`);
  }, [p.want]);

  const team = useMemo(() => new Set(workshopAgents(p.agents).map((a) => a.id)), [p.agents]);
  const mine = p.approvals.filter((x) => team.has(x.agentId));
  const sums = useMemo(() => summarize(recent ?? [], p.agents), [recent, p.agents]);
  const coder = p.agents.find((a) => a.runner === 'code') ?? null;
  const title = openId === NO_PROJECT ? 'Sem projeto' : project?.name ?? 'Oficina';

  return (
    <section className={`shop${p.open ? ' open' : ''}`} id="area-oficina" role="tabpanel" aria-label="Oficina" hidden={p.hidden}>
      <div className="chead">
        {inPage && (
          <button className="tbtn icon-btn" type="button" aria-label="Voltar para os projetos" title="Projetos" onClick={() => go(null)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
          </button>
        )}
        <div className="who"><span className="name">{title}</span><span className="sub">{workshopLine(p.agents)}</span></div>
        {!p.open && mine.length > 0 && <span className="pending">{mine.length === 1 ? '1 pedido' : `${mine.length} pedidos`}</span>}
        <button className="tbtn ctoggle" type="button" aria-expanded={p.open} onClick={() => p.onOpenChange(!p.open)}>{p.open ? 'Fechar' : 'Abrir'}</button>
      </div>

      <div className="shop-body">
        {mine.length > 0 && (
          <div className="stack tight">
            {mine.map((x) => <ApprovalCard key={x.id} approval={x} agentName={p.agents.find((a) => a.id === x.agentId)?.name ?? x.agentId} onRespond={p.onRespond} />)}
          </div>
        )}
        {inPage ? (
          <ProjectPage
            key={openId} project={project} agents={p.agents} version={p.version} want={p.want} preview={p.preview} onAgent={p.onAgent}
            onChanged={() => void loadProjects()} onRemoved={() => { go(null); void loadProjects(); }}
          />
        ) : (
          <>
            {hint && <p className="box warn" role="status">{hint}</p>}
            {failed.projects && <p className="error small" role="alert">Indisponível: não consegui ler os projetos.</p>}
            {failed.tasks && <p className="meta">Indisponível: não consegui ler as tarefas recentes, então os resumos podem estar velhos.</p>}
            {projects?.length === 0 && (
              <p className="muted small">Nenhum projeto ainda. Cadastre a pasta de um projeto para {coder ? named(coder.name, coder.article) : 'quem programa'} trabalhar nela.</p>
            )}
            <ul className="projects">
              {projects?.map((w) => (
                <li key={w.id}>
                  <ProjectButton
                    name={w.name} path={w.path} summary={recent && sums.get(w.id)} agents={p.agents} onOpen={() => go(w.id)}
                    live={p.preview?.workspaceId === w.id && p.preview.state === 'running'}
                  />
                </li>
              ))}
              <li>
                <ProjectButton
                  name="Sem projeto" path={null} summary={recent && sums.get(NO_PROJECT)} agents={p.agents} onOpen={() => go(NO_PROJECT)}
                />
              </li>
            </ul>
            <AddProject coder={coder} onAdded={(w) => { void loadProjects(); go(w.id); }} />
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Um projeto na lista, com o que está acontecendo nele numa linha.
 * `summary` null: as tarefas ainda não chegaram, e a linha fica vazia em vez de dizer "Nada ainda".
 */
function ProjectButton({ name, path, summary: s, agents, onOpen, live = false }: {
  name: string; path: string | null; summary: ProjectSummary | undefined | null; agents: AgentInfo[]; onOpen(): void;
  /** A prévia deste projeto está no ar. */
  live?: boolean;
}) {
  const who = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const queued = s?.queued ? `${s.queued} na fila` : null;
  let state = 'idle';
  let line = '';
  if (s?.active) {
    state = s.active.status === 'waiting_input' ? 'waiting_input' : 'working';
    line = `${who(s.active.assignee)}: ${s.active.title}`;
  } else if (s?.last) line = `Última: ${s.last.title} (${TASK_STATUS[s.last.status].toLowerCase()})`;
  else if (s !== null && !queued) line = 'Nada ainda';
  return (
    <button className="project-btn" type="button" data-state={state} onClick={onOpen}>
      <span className="row between">
        <b className="ellipsis">{name}</b>
        <span className="tags">
          {live && <span className="tag live">prévia no ar</span>}
          {queued && <span className="tag">{queued}</span>}
        </span>
      </span>
      {line && (state === 'idle'
        ? <span className="meta ellipsis">{line}</span>
        : <span className="pill" data-state={state}><span className="ellipsis">{line}</span></span>)}
      {path ? <span className="meta mono ellipsis">{path}</span> : <span className="meta">Imagens e prompts fora de um projeto</span>}
    </button>
  );
}
