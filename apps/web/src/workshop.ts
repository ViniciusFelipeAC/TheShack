import { type AgentInfo, type Approval, named, type PreviewRecipe, type PreviewStatus, sameRecipe, type Task } from '@shack/shared';

/**
 * As duas abas do painel ao lado da casa. Casa: o Renfield e o dia a dia (Quadro, agenda, listas).
 * Oficina: os projetos e quem trabalha neles (o etnaD, a Mina e o Harker), com pedido direto, sem passar pelo chat.
 */
export type Area = 'casa' | 'oficina';
export const AREAS: Array<[Area, string]> = [['casa', 'Casa'], ['oficina', 'Oficina']];
export const parseArea = (v: string | null | undefined): Area => (v === 'oficina' ? 'oficina' : 'casa');

/** A chave das tarefas sem projeto, a mesma que a API aceita em `GET /tasks?workspaceId=none`. */
export const NO_PROJECT = 'none';

/** Quem trabalha na Oficina: todo agente que não é de chat. */
export const workshopAgents = (agents: AgentInfo[]): AgentInfo[] => agents.filter((a) => !a.chat);

/** Quem pode receber tarefa aqui: dentro de um projeto, quem usa projeto; fora, quem não exige um. */
export function offerable(agents: AgentInfo[], inProject: boolean): AgentInfo[] {
  return workshopAgents(agents).filter((a) => a.status !== 'disabled' && (inProject ? a.workspace !== 'none' : a.workspace !== 'required'));
}

/** Pedidos pendentes por aba: os do agente de chat na Casa, os dos outros na Oficina. */
export function areaBadges(approvals: Approval[], agents: AgentInfo[]): Record<Area, number> {
  const chat = new Set(agents.filter((a) => a.chat).map((a) => a.id));
  const casa = approvals.filter((p) => chat.has(p.agentId)).length;
  return { casa, oficina: approvals.length - casa };
}

const joinPt = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`);
const people = (as: AgentInfo[]) => joinPt(as.map((a, i) => named(a.name, a.article, 'o', i === 0)));

/** Uma linha para o cabeçalho da Oficina: quem precisa de você, quem está trabalhando, ou ninguém. */
export function workshopLine(agents: AgentInfo[]): string {
  const team = workshopAgents(agents);
  const waiting = team.filter((a) => a.status === 'waiting_input');
  if (waiting.length) return `${people(waiting)} ${waiting.length > 1 ? 'precisam' : 'precisa'} de você`;
  const working = team.filter((a) => a.status === 'working');
  if (working.length) return `${people(working)} ${working.length > 1 ? 'estão trabalhando' : 'está trabalhando'}`;
  return 'Ninguém trabalhando agora';
}

export type ProjectSummary = {
  /** A tarefa que está rodando ou esperando você. A que espera vem antes: é ela que pede o seu toque. */
  active: Task | null;
  queued: number;
  /** A que terminou por último. */
  last: Task | null;
};

/**
 * O resumo de cada projeto, pelas tarefas mais recentes. As conferências da Mina não levam projeto
 * e ficam de fora, assim como as tarefas do agente de chat.
 */
export function summarize(tasks: Task[], agents: AgentInfo[]): Map<string, ProjectSummary> {
  const team = new Set(workshopAgents(agents).map((a) => a.id));
  const out = new Map<string, ProjectSummary>();
  for (const t of tasks) {
    if (!team.has(t.assignee) || t.reviewOf) continue;
    const key = t.workspaceId ?? NO_PROJECT;
    const s = out.get(key) ?? { active: null, queued: 0, last: null };
    if (t.status === 'running' || t.status === 'waiting_input') {
      if (!s.active || (t.status === 'waiting_input' && s.active.status !== 'waiting_input')) s.active = t;
    } else if (t.status === 'queued') s.queued++;
    else if (!s.last || (t.finishedAt ?? t.createdAt) > (s.last.finishedAt ?? s.last.createdAt)) s.last = t;
    out.set(key, s);
  }
  return out;
}

/**
 * As tarefas de um projeto com as conferências da Mina sobre elas (a conferência não leva o projeto),
 * das mais novas para as mais antigas.
 */
export function timeline(tasks: Task[], reviews: Task[]): Task[] {
  const ids = new Set(tasks.map((t) => t.id));
  const extra = reviews.filter((r) => r.reviewOf && ids.has(r.reviewOf) && !ids.has(r.id));
  return [...tasks, ...extra].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** Agora, na fila (na ordem em que vão rodar) e as que terminaram. A lista chega das mais novas para as mais antigas. */
export function groupTasks(list: Task[]): { now: Task[]; queued: Task[]; done: Task[] } {
  return {
    now: list.filter((t) => t.status === 'running' || t.status === 'waiting_input'),
    queued: list.filter((t) => t.status === 'queued').reverse(),
    done: list.filter((t) => t.status === 'done' || t.status === 'failed' || t.status === 'cancelled'),
  };
}

/** A conferência mais nova de cada entrega, pela tarefa conferida. A lista chega das mais novas para as mais antigas. */
export function latestReviews(reviews: Task[]): Record<string, Task> {
  return Object.fromEntries(reviews.filter((x) => x.reviewOf).reverse().map((x) => [x.reviewOf!, x]));
}

/** A receita da prévia numa frase: "npm start" na pasta barbearia, porta 3000. */
export function recipeText(r: PreviewRecipe): string {
  return `${r.command ? `"${r.command}"` : 'site estático'} na pasta ${r.dir ? `"${r.dir}"` : 'do projeto'}, porta ${r.port}`;
}

/** A entrega mais recente de quem programa no projeto: a que terminou bem por último. */
export function lastDelivery(tasks: Task[], coderId: string | null): Task | null {
  let last: Task | null = null;
  for (const t of tasks) {
    if (t.assignee !== coderId || t.status !== 'done' || !t.finishedAt) continue;
    if (!last || t.finishedAt > last.finishedAt!) last = t;
  }
  return last;
}

/**
 * A receita que quem programa propôs por último, se ela é diferente da que está em uso.
 * Só a última proposta conta: uma mais antiga pode estar velha.
 */
export function latestProposal(tasks: Task[], coderId: string | null, current: PreviewRecipe | null): PreviewRecipe | null {
  let pick: Task | null = null;
  for (const t of tasks) {
    if (t.assignee !== coderId || t.status !== 'done' || !t.result?.preview) continue;
    if (!pick || (t.finishedAt ?? '') > (pick.finishedAt ?? '')) pick = t;
  }
  const p = pick?.result?.preview ?? null;
  return p && !sameRecipe(p, current) ? p : null;
}

/**
 * A prévia no ar mostra o servidor como ele era quando subiu. Uma entrega depois disso pede reiniciar;
 * site estático não, porque os arquivos são lidos a cada pedido.
 */
export function previewIsStale(status: PreviewStatus | null, workspaceId: string, delivery: Task | null): boolean {
  if (!status || status.workspaceId !== workspaceId || status.state !== 'running' || !status.recipe?.command) return false;
  return !!delivery?.finishedAt && !!status.startedAt && delivery.finishedAt > status.startedAt;
}

/** O título da tarefa: a primeira linha do pedido, sem marcação de markdown, cortada numa palavra. */
export function titleFrom(text: string, max = 80): string {
  const line = text.split('\n').map((l) => l.replace(/^[\s#>*-]+/, '').trim()).find(Boolean) ?? '';
  const clean = line.replace(/\s+/g, ' ');
  if (!clean) return 'Pedido pela Oficina';
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
