import { type AgentInfo, named, type Workspace } from '@shack/shared';
import { type FormEvent, useState } from 'react';
import { api, ApiError } from '../live.ts';

export const errText = (err: unknown) => (err instanceof ApiError ? err.message : 'Não consegui falar com o servidor.');

/**
 * Cadastra a pasta de um projeto que já existe. Ficava nas Configurações do Renfield até 2026-12-10,
 * quando os projetos ganharam a aba Oficina.
 */
export function AddProject({ coder, onAdded }: { coder: AgentInfo | null; onAdded(w: Workspace): void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const who = coder ? named(coder.name, coder.article, 'o', true) : 'Quem programa';

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const w = await api<Workspace>('/workspaces', { method: 'POST', body: { name: name.trim(), path: path.trim() } });
      setName('');
      setPath('');
      setOpen(false);
      onAdded(w);
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };

  if (!open) return <button className="btn ghost add-project" type="button" onClick={() => setOpen(true)}>Cadastrar projeto</button>;
  return (
    <form className="stack project-form" onSubmit={add}>
      <h4>Cadastrar projeto</h4>
      <p className="muted small">
        {who} só trabalha dentro das pastas cadastradas e nunca mexe fora delas. Em repositórios git, cada tarefa ganha um branch próprio,
        com commit no fim, e o seu branch fica intocado.
      </p>
      <label htmlFor="wsname" className="sr-only">Nome</label>
      <input id="wsname" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" placeholder="Nome, ex.: meu-app" />
      <label htmlFor="wspath" className="sr-only">Caminho da pasta</label>
      <input
        id="wspath" value={path} onChange={(e) => setPath(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="Caminho completo, ex.: C:\Users\voce\projetos\meu-app"
      />
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy || !name.trim() || !path.trim()}>Cadastrar</button>
        <button className="btn ghost" type="button" onClick={() => { setOpen(false); setError(null); }}>Cancelar</button>
      </div>
    </form>
  );
}

/** Os ajustes de um projeto: branch por tarefa, comandos liberados e tirar o cadastro (a pasta fica). */
export function ProjectSettings({ ws, onChange, onRemoved }: { ws: Workspace; onChange(): void; onRemoved(): void }) {
  const [rules, setRules] = useState(ws.autoApprove.join('\n'));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const patch = async (body: object, done: string) => {
    setError(null);
    setNote(null);
    try {
      await api(`/workspaces/${encodeURIComponent(ws.id)}`, { method: 'PATCH', body });
      setNote(done);
      onChange();
    } catch (err) { setError(errText(err)); }
  };
  const remove = async () => {
    try {
      await api(`/workspaces/${encodeURIComponent(ws.id)}`, { method: 'DELETE' });
      onRemoved();
    } catch (err) { setError(errText(err)); }
  };

  return (
    <details className="project-settings">
      <summary>Ajustes do projeto</summary>
      <div className="stack">
        <p className="meta mono path" title={ws.path}>{ws.path}</p>
        {ws.isGitRepo ? (
          <div className="row between wrap">
            <span className="small">{ws.gitBranching ? 'Cada tarefa ganha um branch próprio.' : 'As tarefas trabalham no branch atual.'}</span>
            <button className="btn small" type="button" onClick={() => void patch({ gitBranching: !ws.gitBranching }, 'Salvo.')}>
              {ws.gitBranching ? 'Usar o branch atual' : 'Um branch por tarefa'}
            </button>
          </div>
        ) : <p className="small muted">A pasta não é um repositório git, então não dá para conferir o que mudou em cada tarefa.</p>}
        <label htmlFor={`rules-${ws.id}`} className="small">
          Comandos liberados, um por linha, além dos do manifesto. Exemplo: <code>Bash(npm run build*)</code>. O resto pede a sua aprovação.
        </label>
        <textarea id={`rules-${ws.id}`} rows={3} value={rules} onChange={(e) => setRules(e.target.value)} />
        <div className="row wrap">
          <button className="btn small primary" type="button" onClick={() => void patch({ autoApprove: rules.split('\n').map((r) => r.trim()).filter(Boolean) }, 'Comandos salvos.')}>
            Salvar comandos
          </button>
          {confirmDelete ? (
            <>
              <button className="btn small danger" type="button" onClick={() => void remove()}>Sim, remover</button>
              <button className="btn small ghost" type="button" onClick={() => setConfirmDelete(false)}>Manter</button>
            </>
          ) : <button className="btn small" type="button" onClick={() => setConfirmDelete(true)}>Remover da Oficina</button>}
        </div>
        {confirmDelete && <p className="meta">Sai só o cadastro: a pasta e os arquivos ficam onde estão.</p>}
        {note && <p className="meta" role="status">{note}</p>}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </details>
  );
}
