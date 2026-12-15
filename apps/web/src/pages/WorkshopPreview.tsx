import { type AgentInfo, named, type PreviewRecipe, type PreviewStatus, sameRecipe, type Workspace } from '@shack/shared';
import { type FormEvent, useState } from 'react';
import { api } from '../live.ts';
import { recipeText } from '../workshop.ts';
import { errText } from './WorkshopSettings.tsx';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// A proposta que você dispensou não volta, até o etnaD propor outra.
const dismissKey = (id: string) => `shack.preview.dismissed.${id}`;
function dismissedRecipe(id: string): PreviewRecipe | null {
  try { return JSON.parse(localStorage.getItem(dismissKey(id)) ?? 'null') as PreviewRecipe | null; } catch { return null; }
}

type Props = {
  ws: Workspace;
  /** A prévia no ar, de qualquer projeto. Nulo enquanto não chegou. */
  status: PreviewStatus | null;
  /** A receita nova que quem programa propôs no relatório. */
  proposal: PreviewRecipe | null;
  coder: AgentInfo | null;
  /** A prévia subiu antes da última entrega: o servidor no ar é o de antes. */
  stale: boolean;
  onChanged(): void;
};

/** A prévia do projeto no navegador do PC: a receita, subir, abrir, parar e o log quando falha. */
export function PreviewCard({ ws, status, proposal, coder, stale, onChanged }: Props) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setDismissed] = useState(0);
  const recipe = ws.preview;
  const offer = proposal && !sameRecipe(proposal, dismissedRecipe(ws.id)) ? proposal : null;
  const mine = status?.workspaceId === ws.id ? status : null;
  const state = mine?.state ?? 'stopped';
  const other = status && status.workspaceId !== ws.id && (status.state === 'running' || status.state === 'starting');
  const who = coder ? named(coder.name, coder.article, 'o', true) : 'Quem programa';

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError(errText(err)); }
    setBusy(false);
  };
  const start = () => act(() => api(`/workspaces/${encodeURIComponent(ws.id)}/preview`, { method: 'POST' }));
  const stop = () => act(() => api('/preview', { method: 'DELETE' }));
  const restart = () => act(async () => { await api('/preview', { method: 'DELETE' }); await api(`/workspaces/${encodeURIComponent(ws.id)}/preview`, { method: 'POST' }); });
  const save = (preview: PreviewRecipe | null) => act(async () => {
    await api(`/workspaces/${encodeURIComponent(ws.id)}`, { method: 'PATCH', body: { preview } });
    setEditing(false);
    onChanged();
  });
  const dismiss = () => {
    try { localStorage.setItem(dismissKey(ws.id), JSON.stringify(proposal)); } catch { /* sem armazenamento */ }
    setDismissed((n) => n + 1);
  };
  // Abrir renova o prazo; o link abre a aba na hora, sem esperar a resposta.
  const renew = () => { void api(`/workspaces/${encodeURIComponent(ws.id)}/preview`, { method: 'POST' }).catch(() => {}); };

  return (
    <section className="preview-card">
      <div className="row between">
        <h4>Prévia</h4>
        {state !== 'stopped' && <span className="pill" data-state={state}>{STATE_TEXT[state]}</span>}
      </div>
      {recipe
        ? <p className="small">{recipeText(recipe)}.</p>
        : !editing && <p className="muted small">Sem receita. Diga como abrir o site deste projeto: a pasta, o comando que sobe o servidor e a porta.</p>}

      {offer && !editing && (
        <div className="box stack tight">
          <p className="small">{who} propôs: {recipeText(offer)}.</p>
          <div className="row wrap">
            <button className="btn small primary" type="button" disabled={busy} onClick={() => void save(offer)}>Usar esta</button>
            <button className="btn small ghost" type="button" onClick={dismiss}>Dispensar</button>
          </div>
        </div>
      )}

      {editing
        ? <RecipeForm ws={ws} busy={busy} onSave={(r) => void save(r)} onRemove={recipe ? () => void save(null) : null} onCancel={() => { setEditing(false); setError(null); }} />
        : (
          <div className="row wrap">
            {state === 'running' && mine?.url && (
              <>
                <a className="btn small primary" href={mine.url} target="_blank" rel="noopener noreferrer" onClick={renew}>Abrir {mine.url.replace(/^https?:\/\/|\/$/g, '')}</a>
                <button className="btn small" type="button" disabled={busy} onClick={() => void restart()}>Reiniciar</button>
              </>
            )}
            {state === 'starting' && <button className="btn small" type="button" disabled>Subindo…</button>}
            {(state === 'running' || state === 'starting') && <button className="btn small" type="button" disabled={busy} onClick={() => void stop()}>Parar</button>}
            {(state === 'stopped' || state === 'failed') && recipe && (
              <button className="btn small primary" type="button" disabled={busy} onClick={() => void start()}>{state === 'failed' ? 'Tentar de novo' : 'Subir prévia'}</button>
            )}
            <button className="btn small ghost" type="button" onClick={() => setEditing(true)}>{recipe ? 'Editar receita' : 'Definir receita'}</button>
          </div>
        )}

      {state === 'running' && mine?.stopsAt && <p className="meta">Para sozinha às {clock(mine.stopsAt)}. Cada Abrir renova o prazo.</p>}
      {stale && <p className="meta">A prévia subiu antes da última entrega. Reinicie para ver o que mudou no servidor.</p>}
      {other && <p className="meta">A prévia de outro projeto está no ar. Subir esta fecha aquela.</p>}
      {mine?.message && <p className={state === 'failed' ? 'error small' : 'meta'} role={state === 'failed' ? 'alert' : undefined}>{mine.message}</p>}
      {mine && mine.log.length > 0 && (
        <details className="preview-log" open={state === 'failed'}>
          <summary>Log</summary>
          <pre>{mine.log.join('\n')}</pre>
        </details>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  );
}

const STATE_TEXT: Record<PreviewStatus['state'], string> = { stopped: 'Parada', starting: 'Subindo', running: 'No ar', failed: 'Falhou' };

/** A receita: a pasta do site, o comando (vazio para site só de arquivos) e a porta. */
function RecipeForm({ ws, busy, onSave, onRemove, onCancel }: {
  ws: Workspace; busy: boolean; onSave(r: PreviewRecipe): void; onRemove: (() => void) | null; onCancel(): void;
}) {
  const [dir, setDir] = useState(ws.preview?.dir ?? '');
  const [command, setCommand] = useState(ws.preview?.command ?? '');
  const [port, setPort] = useState(String(ws.preview?.port ?? 3000));
  const n = Number(port);
  const valid = Number.isInteger(n) && n >= 1024 && n <= 65535;
  const submit = (e: FormEvent) => { e.preventDefault(); if (valid) onSave({ dir: dir.trim(), command: command.trim(), port: n }); };
  const id = (k: string) => `preview-${k}-${ws.id}`;

  return (
    <form className="stack tight preview-form" onSubmit={submit}>
      <label htmlFor={id('dir')} className="small">Pasta do site, dentro do projeto. Vazio: a pasta do projeto.</label>
      <input id={id('dir')} value={dir} onChange={(e) => setDir(e.target.value)} placeholder="ex.: barbearia-v2" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      <label htmlFor={id('cmd')} className="small">Comando que sobe o servidor. Vazio para site só de arquivos (HTML, CSS e JS): a Shack serve a pasta.</label>
      <input id={id('cmd')} className="mono" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="ex.: npm start" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      <label htmlFor={id('port')} className="small">Porta. A Shack passa a porta na variável PORT; se o app tem a porta fixa no código, use a dele.</label>
      <input id={id('port')} type="number" inputMode="numeric" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} />
      {!valid && <p className="error small">Use uma porta de 1024 a 65535.</p>}
      <div className="row wrap">
        <button className="btn small primary" type="submit" disabled={busy || !valid}>Salvar receita</button>
        {onRemove && <button className="btn small" type="button" disabled={busy} onClick={onRemove}>Tirar receita</button>}
        <button className="btn small ghost" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
