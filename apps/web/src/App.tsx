import { Box, Grid2x2, Layers, Loader2, LogOut, Moon, PencilRuler, Settings, Sun } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type AuthUser,
  type ErpMachineRow,
  type ErpMachineSlabRow,
  type ErpSheetRow,
  type ProcessRow,
  type SavedDielineRow,
  type SheetRow,
  type TemplateRow,
} from '@/lib/api.ts';
import type { CatalogEntry } from '@/lib/catalog.ts';
import { ErrorBoundary } from '@/components/ErrorBoundary.tsx';
import { isPrintingPress } from '@/lib/printCost.ts';
import { type ExactSeed, DielineWorkbench } from '@/views/DielineWorkbench.tsx';
import { GangWorkbench } from '@/views/GangWorkbench.tsx';
import { LibraryWorkbench } from '@/views/LibraryWorkbench.tsx';
import { LoginView } from '@/views/LoginView.tsx';
import { MastersWorkbench } from '@/views/MastersWorkbench.tsx';
import { TemplateBuilder } from '@/views/TemplateBuilder.tsx';

type View = 'library' | 'dieline' | 'templates' | 'gang' | 'masters';
const VIEWS: View[] = ['library', 'dieline', 'templates', 'gang', 'masters'];

/** `#/view/sub` <-> state, so refresh and browser Back keep your place */
function useHashRoute(): [string[], (path: string) => void] {
  const read = () =>
    window.location.hash.replace(/^#\/?/, '').split('/').map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p; // hand-edited / truncated URL must not crash the app
      }
    });
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [parts, (path) => (window.location.hash = `/${path}`)];
}

/** light/dark, persisted; dieline paper stays white either way (DESIGN.md) */
function useTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);
  return [dark, () => setDark((d) => !d)];
}

export interface GangSeed {
  source: string; // 'RTE' | 'STE' | 'AUTOBOTTOM' | `tpl:<id>`
  L: number;
  W: number;
  D: number;
}

// Imposition ("how many of this box fit on a sheet") used to be its own tab
// with its own duplicate carton-style picker — merged into Dieline as a third
// mode (2D / 3D / Imposition) since it always needs a dieline built there
// first anyway. Templates stays separate: it's a genuinely different job
// (authoring reusable parametric formulas, saved to a different table) not a
// "pick a box and look at it" workflow like Dieline/Imposition are.
const NAV_ALL: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'library', label: 'Library', icon: <Layers /> },
  { id: 'dieline', label: 'Dieline', icon: <Box /> },
  { id: 'templates', label: 'Templates', icon: <PencilRuler /> },
  { id: 'gang', label: 'Gang job', icon: <Grid2x2 /> },
  { id: 'masters', label: 'Masters', icon: <Settings /> },
];
// customers get a curated Library + Gang Job only — Templates/Masters/Dieline
// are internal tooling, not meant for customer eyes
const CUSTOMER_VIEWS = new Set<View>(['library', 'gang']);

export function App() {
  const [user, setUser] = useState<AuthUser | null | 'loading'>('loading');

  useEffect(() => {
    api.auth
      .me()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  if (user === 'loading') {
    return (
      <div className="bg-background text-muted-foreground flex h-screen items-center justify-center">
        <Loader2 className="animate-spin" />
      </div>
    );
  }
  if (!user) return <LoginView onAuthed={setUser} />;
  return <Workspace user={user} onLoggedOut={() => setUser(null)} />;
}

function Workspace({ user, onLoggedOut }: { user: AuthUser; onLoggedOut: () => void }) {
  const [route, navigate] = useHashRoute();
  const rawView: View = VIEWS.includes(route[0] as View) ? (route[0] as View) : 'library';
  const setView = (v: View) => navigate(v);
  const [dark, toggleTheme] = useTheme();
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [sheets, setSheets] = useState<SheetRow[]>([]);
  const [erpSheets, setErpSheets] = useState<ErpSheetRow[]>([]);
  const [erpMachines, setErpMachines] = useState<ErpMachineRow[]>([]);
  const [erpMachineSlabs, setErpMachineSlabs] = useState<ErpMachineSlabRow[]>([]);
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const [dielines, setDielines] = useState<SavedDielineRow[]>([]);
  // the saved-dielines list can be genuinely slow on its first fetch per server
  // process (a real remote-DB round trip, cached after — see the API) — without
  // this, a large library just looks empty/broken for several seconds
  const [dielinesLoading, setDielinesLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [gangSeed, setGangSeed] = useState<GangSeed | null>(null);
  // bumping this remounts the Gang page blank ("New job")
  const [gangKey, setGangKey] = useState(0);
  // pasting, punching and lamination rows share Machine_Master — only presses can be printed on
  const presses = useMemo(() => erpMachines.filter(isPrintingPress), [erpMachines]);
  const [exactSeed, setExactSeed] = useState<ExactSeed | null>(null);

  const refresh = useCallback(() => {
    // templates/sheets/dielines degrade gracefully server-side (empty list /
    // fallback test sheets) when the DB isn't reachable — a rejection here means
    // the request itself failed, not just that data was unavailable. ERP
    // sheets/machines degrade to [] server-side too (no connection configured
    // yet, or the ERP server itself unreachable) — never blocks the rest.
    //
    // Each call updates its own state as soon as IT resolves, rather than
    // batching into one Promise.allSettled — dielines can genuinely take a
    // few seconds on a fresh server process (see the loading-spinner comment
    // below), and batching would hold templates/sheets/ERP data back in the
    // UI for just as long even though they're ready almost immediately.
    api.list().then(setTemplates).catch(() => {});
    api.sheets.list().then(setSheets).catch(() => {});
    api.erp.sheets().then(setErpSheets).catch(() => {});
    api.erp.machines().then(setErpMachines).catch(() => {});
    api.erp.machineSlabs().then(setErpMachineSlabs).catch(() => {});
    api.processes.list().then(setProcesses).catch(() => {});
    api.dielines
      .list()
      .then(setDielines)
      .catch(() => {})
      .finally(() => setDielinesLoading(false));
  }, []);

  useEffect(refresh, [refresh]);

  useEffect(() => {
    const check = () => api.health().then((ok) => setApiDown(!ok)).catch(() => setApiDown(true));
    check();
    const id = setInterval(check, 15000);
    return () => clearInterval(id);
  }, []);

  const nav = user.role === 'customer' ? NAV_ALL.filter((t) => CUSTOMER_VIEWS.has(t.id)) : NAV_ALL;
  const view = CUSTOMER_VIEWS.has(rawView) || user.role !== 'customer' ? rawView : 'library';

  const addToGang = (e: CatalogEntry, dims: Record<string, number>) => {
    const source =
      e.kind === 'builtin'
        ? e.id.slice(2).replace('-hang', '').replace('-euro', '')
        : e.kind === 'exact'
          ? `exact:${e.id.slice(2)}`
          : `tpl:${e.templateId}`;
    setGangSeed({ source, L: dims.L ?? 90, W: dims.W ?? 35, D: dims.D ?? 120 });
    setView('gang');
  };

  return (
    <div className="bg-canvas text-foreground flex h-screen">
      <aside className="bg-background flex w-[72px] shrink-0 flex-col items-center gap-1 border-r py-3">
        <div className="bg-primary text-primary-foreground mb-3 flex size-9 items-center justify-center rounded-xl shadow-sm" title="Carton Layout">
          <Box className="size-5" />
        </div>
        <nav className="flex flex-col items-center gap-1">
          {nav.map((t) => (
            <TabButton key={t.id} active={view === t.id} onClick={() => setView(t.id)} icon={t.icon}>
              {t.label}
            </TabButton>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-2">
          {apiDown && (
            <span
              className="bg-destructive/10 text-destructive rounded-md px-1.5 py-1 text-center text-[10px] leading-tight font-medium"
              title="API offline — run npm run dev -w api"
            >
              API
              <br />
              offline
            </span>
          )}
          <UserMenu user={user} onLoggedOut={onLoggedOut} dark={dark} onToggleTheme={toggleTheme} />
        </div>
      </aside>

      {/* `grid` (not just a plain block) so the single view element inside
          stretches to fill both axes of this flex item automatically — a
          plain block child sizes to its OWN content height instead, which
          silently clipped a sidebar Card's content once it got tall enough
          (min-h-0/overflow-auto further down only works if every ancestor in
          the chain actually has a bounded height to begin with) */}
      <div className="grid min-w-0 flex-1 overflow-hidden">
        <ErrorBoundary key={view}>
          {view === 'library' && (
            <LibraryWorkbench
              templates={templates}
              dielines={dielines}
              dielinesLoading={dielinesLoading}
              onAddToGang={addToGang}
              user={user}
              onCatalogChange={refresh}
              openId={route[1] || null}
              onOpen={(id) => navigate(id ? `library/${encodeURIComponent(id)}` : 'library')}
            />
          )}
          {view === 'dieline' && (
            <DielineWorkbench
              templates={templates}
              sheets={sheets}
              erpSheets={erpSheets}
              erpMachines={presses}
              seed={exactSeed}
              onSeedUsed={() => setExactSeed(null)}
              onLibraryChange={refresh}
            />
          )}
          {view === 'templates' && (
            <TemplateBuilder
              rows={templates}
              onSaved={refresh}
              onUseExact={(s) => {
                setExactSeed(s);
                setView('dieline');
              }}
            />
          )}
          {view === 'gang' && (
            <GangWorkbench
              key={gangKey}
              userId={user.id}
              canQuote={user.role !== 'customer'}
              onNewJob={() => setGangKey((k) => k + 1)}
              sheets={sheets}
              erpSheets={erpSheets}
              erpMachines={presses}
              erpMachineSlabs={erpMachineSlabs}
              processes={processes}
              templates={templates}
              savedDielines={dielines}
              seed={gangSeed}
              onSeedUsed={() => setGangSeed(null)}
            />
          )}
          {view === 'masters' && (
            <MastersWorkbench sheets={sheets} erpSheets={erpSheets} erpMachines={erpMachines} onChange={refresh} />
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}

function UserMenu({
  user,
  onLoggedOut,
  dark,
  onToggleTheme,
}: {
  user: AuthUser;
  onLoggedOut: () => void;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const label = user.name || user.email;
  const initial = label.trim().charAt(0).toUpperCase() || '?';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={label}
        aria-label={`Account: ${label}`}
        className="hover:ring-primary/30 flex size-9 items-center justify-center rounded-full ring-2 ring-transparent transition"
      >
        <span className="bg-accent text-accent-foreground flex size-8 items-center justify-center rounded-full text-sm font-semibold">
          {initial}
        </span>
      </button>
      {/* opens to the right of the rail, bottom-aligned — the avatar sits at
          the rail's foot, so a downward dropdown would render off-screen */}
      {open && (
        <div className="bg-popover absolute bottom-0 left-full z-30 ml-2 w-56 rounded-xl border p-1 text-sm shadow-xl">
          <div className="border-b px-3 py-2">
            <div className="truncate font-medium">{label}</div>
            <div className="text-muted-foreground truncate text-xs">
              {user.email} · {user.role === 'customer' ? 'customer' : 'internal'}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="hover:bg-accent mt-1 flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left"
          >
            {dark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />} {dark ? 'Light mode' : 'Dark mode'}
          </button>
          <button
            type="button"
            onClick={() => api.auth.logout().finally(onLoggedOut)}
            className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left"
          >
            <LogOut className="size-3.5" /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`group flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-[10.5px] font-medium transition-colors [&_svg]:size-5 ${
        active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}
