import { useEffect, useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { useClub } from '@/store';
import { message, requestBackend } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, Spinner } from '@/components/common';

export function Login() {
  const { login, bootstrap } = useClub();
  const [mode, setMode] = useState<'loading' | 'login' | 'bootstrap'>('loading');
  const [name, setName] = useState('BOB');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    requestBackend('/api/auth/state')
      .then(s => { if (alive) setMode(s.bootstrap ? 'bootstrap' : 'login'); })
      .catch(() => { if (alive) setMode('login'); });
    return () => { alive = false; };
  }, []);

  const submit = async () => {
    setErr(null);
    if (!email.trim() || !password) { setErr('Informe e-mail e senha.'); return; }
    if (mode === 'bootstrap') {
      if (!name.trim()) { setErr('Informe o nome do administrador.'); return; }
      if (password.length < 8) { setErr('A senha precisa ter pelo menos 8 caracteres.'); return; }
      if (password !== confirm) { setErr('As senhas não conferem.'); return; }
    }
    setBusy(true);
    try {
      if (mode === 'bootstrap') await bootstrap(name.trim(), email.trim(), password);
      else await login(email.trim(), password);
    } catch (e) { setErr(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-dvh place-items-center px-6 py-8">
      <div className="panel ember-border w-full max-w-md p-8">
        <img src="/emblem.webp" alt="Emblema Carniceiros MC" className="mx-auto size-24 drop-shadow-[0_8px_24px_rgba(216,54,42,0.35)]" />
        <h1 className="mt-4 text-center font-display text-3xl text-bone">{mode === 'bootstrap' ? 'Criar administrador' : 'Central Carniceiros MC'}</h1>
        <p className="mt-2 text-center text-sm text-muted-foreground">
          {mode === 'bootstrap'
            ? 'Primeiro acesso: cadastre o e-mail e a senha do administrador do clube. Só ele poderá editar os dados.'
            : 'Acesso restrito aos integrantes. Entre com o e-mail e a senha cadastrados no seu convite.'}
        </p>
        {mode === 'loading'
          ? <div className="mt-6 flex justify-center"><Spinner className="text-amber" /></div>
          : <form className="mt-6 grid gap-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
              {mode === 'bootstrap' && (
                <Field label="Nome do administrador">
                  <Input value={name} onChange={e => setName(e.target.value)} placeholder="BOB" autoFocus />
                </Field>
              )}
              <Field label="E-mail">
                <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="voce@exemplo.com" autoComplete="email" autoFocus={mode !== 'bootstrap'} />
              </Field>
              <Field label="Senha">
                <Input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === 'bootstrap' ? 'Mínimo 8 caracteres' : 'Sua senha'} autoComplete={mode === 'bootstrap' ? 'new-password' : 'current-password'} />
              </Field>
              {mode === 'bootstrap' && (
                <Field label="Confirmar senha">
                  <Input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Repita a senha" autoComplete="new-password" />
                </Field>
              )}
              {err && <div className="rounded-lg border border-blood/40 bg-blood/10 px-3 py-2 text-sm text-blood-bright">{err}</div>}
              <Button type="submit" disabled={busy} className="w-full">
                {busy ? <Spinner /> : mode === 'bootstrap' ? <ShieldCheck className="size-4" /> : <LogIn className="size-4" />}
                {mode === 'bootstrap' ? 'Criar conta de administrador' : 'Entrar'}
              </Button>
              {mode === 'login' && <p className="text-center text-xs text-muted-foreground">Recebeu um link de convite? Abra-o para cadastrar seu e-mail e senha no primeiro acesso.</p>}
            </form>}
      </div>
    </div>
  );
}