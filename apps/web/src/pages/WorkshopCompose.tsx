import { type AgentInfo, named } from '@shack/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../live.ts';
import { Portrait } from '../Portrait.tsx';
import { useAttachments } from '../useAttachments.ts';
import { titleFrom } from '../workshop.ts';
import { PendingTray } from './ChatAttachments.tsx';
import { errText } from './WorkshopSettings.tsx';

type Props = {
  /** Quem pode receber a tarefa aqui (ver `offerable` em workshop.ts). */
  agents: AgentInfo[];
  /** Todos os agentes, para o texto da Mina dizer para quem o prompt vai depois. */
  all: AgentInfo[];
  workspaceId: string | null;
  /** O agente pedido no painel dele. Muda o `n` a cada pedido. */
  want: { agentId: string; n: number } | null;
  onSent(): void;
};

/** O que cada tipo de agente faz com o pedido, numa linha. */
function hintFor(a: AgentInfo, all: AgentInfo[]): string {
  const coder = all.find((x) => x.runner === 'code');
  if (a.runner === 'code') return 'Trabalha só dentro da pasta do projeto e manda um relatório no fim.';
  if (a.runner === 'text') return coder ? `Escreve o prompt. Ele aparece aqui embaixo, com o botão para mandar ${named(coder.name, coder.article, 'ao')}.` : 'Escreve o prompt.';
  if (a.runner === 'design') return 'Faz as imagens nos formatos do Instagram. Anexe fotos se quiser que elas entrem.';
  return a.role;
}

/**
 * Pedido direto a um agente, sem passar pelo Renfield: o texto vai como você escreveu,
 * e a tarefa não gasta uma volta do chat.
 */
export function TaskComposer({ agents, all, workspaceId, want, onSent }: Props) {
  const [to, setTo] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [limitNote, setLimitNote] = useState<string | null>(null);
  const { files, attach, drop, clear, ready, uploading, failed } = useAttachments();
  const picker = useRef<HTMLInputElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!want || !agents.some((a) => a.id === want.agentId)) return;
    setTo(want.agentId);
    input.current?.focus();
  }, [want]);

  const agent = agents.find((a) => a.id === to) ?? agents.find((a) => a.runner === 'code') ?? agents[0] ?? null;
  if (!agent) return <p className="meta">Nenhum agente da Oficina pode receber tarefa aqui agora.</p>;
  const design = agent.runner === 'design';

  const pick = (a: AgentInfo) => {
    setTo(a.id);
    setNote(null);
    // Só o Harker recebe anexos: trocar para outro agente tira as fotos escolhidas.
    if (a.runner !== 'design') { clear(); setLimitNote(null); }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const prompt = text.trim();
    if (!prompt || busy || uploading) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await api('/tasks', {
        method: 'POST',
        body: {
          assignee: agent.id,
          // O "Prompt:" sai do título quando o prompt pronto vai para quem programa (TaskReport.tsx).
          title: agent.runner === 'text' ? `Prompt: ${titleFrom(prompt)}` : titleFrom(prompt),
          prompt,
          ...(workspaceId ? { workspaceId } : {}),
          ...(design && ready.length ? { attachmentIds: ready.map((f) => f.attachment!.id) } : {}),
        },
      });
      setText('');
      clear();
      setLimitNote(null);
      const who = named(agent.name, agent.article, 'o', true);
      setNote(agent.status === 'idle' ? `Mandado. ${who} vai começar.` : `Na fila. ${who} começa quando terminar o que está fazendo.`);
      onSent();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };

  const label = `Mandar ${named(agent.name, agent.article, 'ao')}`;
  return (
    <form className="task-form" onSubmit={send}>
      <div className="who-pick" role="radiogroup" aria-label="Para quem é a tarefa">
        {agents.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={a.id === agent.id} onClick={() => pick(a)}>
            <Portrait id={a.id} appearance={a.appearance} />
            {a.name}
          </button>
        ))}
      </div>
      <p className="meta">{hintFor(agent, all)}</p>
      <label htmlFor="task-text" className="sr-only">O pedido</label>
      {/* Enter quebra a linha, porque pedido de tarefa costuma ter várias. Ctrl+Enter (ou Cmd+Enter) manda. */}
      <textarea
        id="task-text" ref={input} rows={3} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        placeholder={agent.runner === 'text' ? 'Descreva o que você quer construir.' : `O que ${named(agent.name, agent.article)} deve fazer?`}
      />
      {design && (
        <>
          <input
            ref={picker} type="file" multiple accept="image/*" hidden
            onChange={(e) => { setLimitNote(attach([...(e.target.files ?? [])])); e.target.value = ''; }}
          />
          <PendingTray items={files} onRemove={drop} />
          {(limitNote || failed?.error) && <p className="error small" role="alert">{limitNote ?? failed!.error}</p>}
        </>
      )}
      <div className="row between wrap">
        {design
          ? <button className="btn small" type="button" onClick={() => picker.current?.click()}>Anexar fotos</button>
          : <span className="meta hide-touch">Ctrl+Enter manda</span>}
        <button className="btn primary" type="submit" disabled={!text.trim() || busy || uploading}>
          {busy ? 'Mandando…' : uploading ? 'Enviando as fotos…' : label}
        </button>
      </div>
      {note && <p className="meta" role="status">{note}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  );
}
