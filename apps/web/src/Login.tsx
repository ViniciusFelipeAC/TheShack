import { type FormEvent, useState } from 'react';
import { api, ApiError, tokenStore } from './live.ts';
import { defaultDeviceName, isIOS, isStandalone } from './pwa.ts';

export function Login({ onDone }: { onDone(): void }) {
  const touch = matchMedia('(pointer: coarse)').matches;
  const [mode, setMode] = useState<'code' | 'token'>(touch ? 'code' : 'token');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState(defaultDeviceName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const offline = 'Não consegui falar com o servidor. Ele está rodando?';
  // No iPhone, o app instalado não enxerga o login feito no Safari: o certo é instalar primeiro e entrar pelo ícone.
  const installFirst = isIOS() && !isStandalone();

  const submitToken = async (e: FormEvent) => {
    e.preventDefault();
    tokenStore.set(token.trim());
    try { await api('/me'); onDone(); } catch (err) {
      tokenStore.clear();
      setError(err instanceof ApiError && err.status === 401 ? 'Esse token não foi aceito. Confira se copiou inteiro.' : offline);
    }
  };
  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token: string }>('/auth/pair', { method: 'POST', body: { code: code.trim(), deviceName: name.trim() || 'Celular', kind: touch ? 'mobile' : 'web' } });
      tokenStore.set(r.token);
      onDone();
    } catch (err) {
      setError(!(err instanceof ApiError) || err.status >= 500 ? offline
        : err.status === 429 ? 'Muitas tentativas erradas. Espere alguns minutos e gere um código novo no computador.'
          : 'Esse código não vale: confira os números ou gere outro no computador (ele dura 5 minutos e só funciona uma vez).');
    }
    setBusy(false);
  };

  return (
    <main className="center">
      <div className="panel login">
        <h1 className="brand">THE SHACK</h1>
        {installFirst && (
          <div className="box warn">
            <p><b>Instale antes de entrar.</b> Toque em <b>Compartilhar</b> (o quadrado com a seta, embaixo) e depois em <b>Adicionar à Tela de Início</b>. Abra a Shack pelo ícone novo e entre por lá: assim ela abre em tela cheia e pode mandar notificações.</p>
          </div>
        )}
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-pressed={mode === 'code'} onClick={() => { setMode('code'); setError(null); }}>Código de pareamento</button>
          <button type="button" role="tab" aria-pressed={mode === 'token'} onClick={() => { setMode('token'); setError(null); }}>Token</button>
        </div>
        {mode === 'code' ? (
          <form className="stack" onSubmit={submitCode}>
            <p>No computador, abra <b>Menu</b>, <b>Configurações</b>, <b>Dispositivos</b> e toque em <b>Gerar código</b>.</p>
            <label htmlFor="code" className="sr-only">Código de 6 dígitos</label>
            <input id="code" className="code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" placeholder="000000" autoFocus={!installFirst} />
            <label htmlFor="devname" className="small muted">Nome deste aparelho</label>
            <input id="devname" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
            {error && <p className="error">{error}</p>}
            <button className="btn primary" type="submit" disabled={code.length !== 6 || busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
          </form>
        ) : (
          <form className="stack" onSubmit={submitToken}>
            <p>Cole o token deste dispositivo para entrar.</p>
            <label htmlFor="token" className="sr-only">Token</label>
            <input id="token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="shk_…" autoFocus={!touch} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            {error && <p className="error">{error}</p>}
            <button className="btn primary" type="submit" disabled={!token.trim()}>Entrar</button>
            <p className="muted small">Não tem um token? Na pasta do projeto, rode <code>npm run token -- --name "Meu PC"</code>.</p>
          </form>
        )}
      </div>
    </main>
  );
}
