import { buildDieline } from 'carton-core';
import { Box, Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DielineThumb } from '@/components/DielineThumb.tsx';
import { api, type AuthUser } from '@/lib/api.ts';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';

/** full-screen sign in / sign up — gates the whole app until there's a session */
export function LoginView({ onAuthed }: { onAuthed: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = mode === 'login' ? await api.auth.login(email, password) : await api.auth.signup(email, password, name || undefined);
      onAuthed(user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // the product itself as the artwork — a real engine-built dieline, not a stock image
  const art = useMemo(() => {
    try {
      return buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
    } catch {
      return null;
    }
  }, []);

  return (
    <div className="bg-canvas grid h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden border-r bg-white lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-neutral-900">
          <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <Box className="size-4.5" />
          </span>
          Carton Layout
        </div>
        <DielineThumb dieline={art} className="mx-auto h-[52vh] w-full max-w-xl" />
        <div className="max-w-md">
          <p className="text-2xl leading-tight font-semibold tracking-tight text-neutral-900">
            Dielines, 3D previews and gang sheets — from one set of dimensions.
          </p>
          <p className="mt-2 text-sm text-neutral-500">Parametric cartons · exact DXF/SVG import · imposition · costing.</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-4">
      <div className="bg-background w-full max-w-sm rounded-2xl border p-8 shadow-xl">
        <div className="mb-6 flex flex-col gap-1">
          <Box className="text-primary mb-2 size-7 lg:hidden" />
          <h1 className="text-xl font-semibold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
          <p className="text-muted-foreground text-sm">
            {mode === 'login' ? 'Sign in to your workspace' : 'Create your workspace account'}
          </p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          {mode === 'signup' && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Name (optional)</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={mode === 'signup' ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
            {mode === 'signup' && <p className="text-muted-foreground text-xs">At least 8 characters.</p>}
          </div>

          {error && <p className="text-destructive text-sm">{error}</p>}

          <Button type="submit" disabled={busy} size="lg" className="mt-2">
            {busy && <Loader2 className="animate-spin" />}
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <p className="text-muted-foreground mt-5 text-center text-sm">
          {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === 'login' ? 'signup' : 'login'));
              setError(null);
            }}
            className="text-primary font-medium hover:underline"
          >
            {mode === 'login' ? 'Sign up' : 'Sign in'}
          </button>
        </p>
      </div>
      </div>
    </div>
  );
}
