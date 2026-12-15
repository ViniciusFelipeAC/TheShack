import type { AgentInfo, PreviewStatus, Task, Workspace } from '@shack/shared';
import { useEffect, useState } from 'react';
import { api } from '../live.ts';
import { TASK_STATUS, TaskItem } from '../TaskItem.tsx';
import { groupTasks, lastDelivery, latestProposal, latestReviews, NO_PROJECT, offerable, previewIsStale, timeline, workshopAgents } from '../workshop.ts';
import { TaskComposer } from './WorkshopCompose.tsx';
import { PreviewCard } from './WorkshopPreview.tsx';
import { ProjectSettings } from './WorkshopSettings.tsx';

type Props = {
  /** null: as tarefas sem projeto (imagens e prompts soltos). */
  project: Workspace | null;
  agents: AgentInfo[];
  /** Muda a cada evento de tarefa de quem trabalha na Oficina. */
  version: number;
  want: { agentId: string; n: number } | null;
  /** A prévia no ar, de qualquer projeto. */
  preview: PreviewStatus | null;
  /** Abre o painel do agente na casa, com os passos, o cancelar e as aprovações. */
  onAgent(id: string): void;
  onChanged(): void;
  onRemoved(): void;
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Um projeto na Oficina: o pedido direto, o que está rodando, a fila e o que já foi feito. */
export function ProjectPage({ project, agents, version, want, preview, onAgent, onChanged, onRemoved }: Props) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [reviews, setReviews] = useState<Task[]>([]);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(0);
  const key = project?.id ?? NO_PROJECT;
  // A conferência da Mina não leva o projeto: as dela entram pela tarefa conferida.
  const reviewer = project ? agents.find((a) => a.runner === 'text') ?? null : null;

  useEffect(() => {
    let alive = true;
    // Eventos de progresso chegam em rajadas; espera um pouco para buscar uma vez só.
    const timer = setTimeout(async () => {
      try {
        const [own, rv] = await Promise.all([
          api<{ items: Task[] }>(`/tasks?workspaceId=${encodeURIComponent(key)}&limit=40`),
          reviewer ? api<{ items: Task[] }>(`/tasks?assignee=${encodeURIComponent(reviewer.id)}&limit=40`) : Promise.resolve({ items: [] as Task[] }),
        ]);
        if (!alive) return;
        setTasks(own.items);
        setReviews(rv.items);
        setFailed(false);
      } catch { if (alive) setFailed(true); }
    }, tasks === null ? 0 : 400);
    return () => { alive = false; clearTimeout(timer); };
    // A lista de agentes muda a cada passo de qualquer um; buscar de novo só com evento de tarefa ou pedido novo.
  }, [key, version, sent, reviewer?.id]);

  const team = new Set(workshopAgents(agents).map((a) => a.id));
  // Sem projeto, as conferências ficam de fora: elas pertencem ao projeto da entrega conferida.
  const own = (tasks ?? []).filter((t) => team.has(t.assignee) && (project !== null || !t.reviewOf));
  const { now, queued, done } = groupTasks(project ? timeline(own, reviews) : own);
  const latest = latestReviews(reviews);
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  // A prévia é de quem programa: a receita que ele propõe e a entrega que deixa o servidor no ar velho.
  const coder = agents.find((a) => a.runner === 'code') ?? null;
  const delivery = project ? lastDelivery(own, coder?.id ?? null) : null;

  return (
    <div className="stack project">
      <TaskComposer agents={offerable(agents, project !== null)} all={agents} workspaceId={project?.id ?? null} want={want} onSent={() => setSent((n) => n + 1)} />
      {project && (
        <PreviewCard
          ws={project} status={preview} coder={coder} onChanged={onChanged}
          proposal={latestProposal(own, coder?.id ?? null, project.preview)} stale={previewIsStale(preview, project.id, delivery)}
        />
      )}
      {failed && <p className="error small" role="alert">Indisponível: não consegui ler as tarefas {project ? 'deste projeto' : 'sem projeto'}.</p>}
      {now.length > 0 && (
        <section>
          <h4>Agora</h4>
          <ul className="history">
            {now.map((t) => (
              <li key={t.id}>
                <div className="row between">
                  <span className="strong ellipsis">{t.title}</span>
                  <span className="pill" data-state={t.status === 'waiting_input' ? 'waiting_input' : 'working'}>{TASK_STATUS[t.status]}</span>
                </div>
                <div className="row between">
                  <span className="meta">{nameOf(t.assignee)}{t.startedAt ? ` · começou às ${clock(t.startedAt)}` : ''}</span>
                  <button className="btn small" type="button" onClick={() => onAgent(t.assignee)}>Acompanhar</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {queued.length > 0 && (
        <section>
          <h4>Na fila</h4>
          <ul className="dlist">{queued.map((t) => <li key={t.id}>{t.title} <span className="meta">· {nameOf(t.assignee)}</span></li>)}</ul>
        </section>
      )}
      <section>
        <h4>Feito</h4>
        {tasks === null && !failed && <p className="meta">Carregando…</p>}
        {tasks !== null && done.length === 0 && <p className="meta">Nada ainda.</p>}
        <ul className="history">
          {done.map((t) => <TaskItem key={t.id} task={t} agents={agents} review={latest[t.id] ?? null} who={nameOf(t.assignee)} />)}
        </ul>
      </section>
      {project && <ProjectSettings key={project.id} ws={project} onChange={onChanged} onRemoved={onRemoved} />}
    </div>
  );
}
