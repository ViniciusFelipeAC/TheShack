import type { AgentInfo, Task } from '@shack/shared';
import { TaskReport } from './TaskReport.tsx';

export const TASK_STATUS: Record<Task['status'], string> = {
  queued: 'Na fila', running: 'Em andamento', waiting_input: 'Esperando você', done: 'Concluída', failed: 'Falhou', cancelled: 'Cancelada',
};
const VERIFY_TEXT = { ok: 'conferida', suspect: 'suspeita', unverified: 'não conferida' } as const;

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const tokens = (t: Task) => {
  if (!t.usage) return null;
  const n = t.usage.inputTokens + t.usage.outputTokens;
  return n < 1000 ? `${n} tokens` : `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil tokens`;
};

/**
 * Uma tarefa que terminou: estado, quando, tokens, o relatório e a nota de passagem.
 * No painel do agente e na página do projeto da Oficina; lá, `who` diz quem fez.
 */
export function TaskItem({ task: t, agents, review, who }: { task: Task; agents: AgentInfo[]; review?: Task | null; who?: string }) {
  return (
    <li>
      <div className="row between">
        <span className="strong ellipsis">{t.title}</span>
        <span className="tags">
          {t.result?.verification && t.result.verification.status !== 'ok' && <span className={`tag ${t.result.verification.status}`}>{VERIFY_TEXT[t.result.verification.status]}</span>}
          <span className={`tag ${t.status}`}>{TASK_STATUS[t.status]}</span>
        </span>
      </div>
      <span className="meta">{who ? `${who} · ` : ''}{when(t.finishedAt ?? t.createdAt)}{tokens(t) ? ` · ${tokens(t)}` : ''}</span>
      {t.result && <TaskReport task={t} agents={agents} review={review ?? null} />}
      {t.handoff && (
        <details>
          <summary>Nota de passagem</summary>
          <p className="pre">{t.handoff}</p>
        </details>
      )}
      {t.status === 'failed' && t.error && <p className="meta">{t.error}</p>}
    </li>
  );
}
