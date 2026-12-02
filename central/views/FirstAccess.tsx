import { useEffect, useState } from 'react';
import { KeyRound, LogIn } from 'lucide-react';
import { useClub } from '@/store';
import { message, requestBackend } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, Spinner } from '@/components/common';

export function FirstAccess() {
  const { invite, acceptInvite, clearInvite } = useClub();
  const [peek, setPeek] = useState<'loading' | 'ok' | 'invalid'>('loading');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [emailLocked, setEmailLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!invite) { setPeek('invalid'); return; }
    let alive = true;
    requestBackend(`/api/auth/invite?token=${encodeURIComponent(invite)}`)
      .then(info => {
        if (!alive) return;
        setName(info.name ?? '');
        if (info.email) { setEmail(info.email); setEmailLocked(true); }
        setPeek('ok');
      })
      .catch(() => { if (alive) setPeek('invalid'); });
    return () => { alive = false; };
  }, [invite]);

  const submit = async () => {
    setErr(null);
    if (!email.trim()) { setErr('Informe seu e-mail.'); return; }
    if (password.length < 8) { setErr('A senha precisa ter pelo menos 8 caracteres.'); return; }
    if (password !== confirm) { setErr('As senhas não conferem.'); return; }
    setBusy(true);
    try { await acceptInvite(invite!, email.trim(), password); }
    catch (e) { setErr(message(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-dvh place-items-center px-6 py-8">
      <div className="panel ember-border w-full max-w-md p-8">
        <img src="/emblem.webp" alt="Emblema Carniceiros MC" className="mx-auto size-24 drop-shadow-[0_8px_24px_rgba(216,54,42,0.35)]" />
        {peek === 'loading' && <div className="mt-6 flex justify-center"><Spinner className="text-amber" /></div>}
        {peek === 'invalid' && (
          <div className="mt-4 text-center">
            <h1 className="font-display text-3xl text-bone">Convite inválido</h1>
            <p className="mt-2 text-sm text-muted-foreground">Este link de convite expirou ou já foi usado. Peça ao administrador um novo link, ou entre se já cadastrou sua senha.</p>
            <Button className="mt-5 w-full" onClick={clearInvite}><LogIn className="size-4" /> Ir para o login</Button>
          </div>
        )}
        {peek === 'ok' && (
          <>
            <h1 className="mt-4 text-center font-display text-3xl text-bone">Primeiro acesso</h1>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              {name ? <>Olá, <strong className="text-bone">{name}</strong>! </> : null}
              Cadastre seu e-mail e uma senha para entrar na central do clube. Seu acesso é somente leitura.
            </p>
            <form className="mt-6 grid gap-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
              <Field label="E-mail">
                <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="voce@exemplo.com" autoComplete="email" disabled={emailLocked} autoFocus={!emailLocked} />
              </Field>
              <Field label="Senha">
                <Input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" autoComplete="new-password" autoFocus={emailLocked} />
              </Field>
              <Field label="Confirmar senha">
                <Input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Repita a senha" autoComplete="new-password" />
              </Field>
              {err && <div className="rounded-lg border border-blood/40 bg-blood/10 px-3 py-2 text-sm text-blood-bright">{err}</div>}
              <Button type="submit" disabled={busy} className="w-full">{busy ? <Spinner /> : <KeyRound className="size-4" />} Ativar meu acesso</Button>
              <button type="button" onClick={clearInvite} className="text-center text-xs text-muted-foreground transition-colors hover:text-amber">Já tenho senha? Entrar</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}