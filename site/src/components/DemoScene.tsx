import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock } from 'lucide-react';

import { DEMO_ITEMS, type DemoItem } from '../lib/data';
import { cn } from '../lib/ui';
import { Keycap } from './Keycap';
import { OverlaySim, type KeyMods } from './OverlaySim';

type FillAction = 'password' | 'username_then_password' | 'username';

const OVERLAY_W = 420;
const OVERLAY_H = 340;
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Same modifier-to-action mapping as the real overlay (OverlayApp.tsx). */
function actionFor(item: DemoItem, mods: KeyMods): FillAction {
  const hasUsername = !!item.username;
  if (mods.ctrlKey || mods.metaKey) return hasUsername ? 'username_then_password' : 'password';
  if (mods.altKey) return hasUsername ? 'username' : 'password';
  return 'password';
}

function CursorGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
      fill="hsl(170 30% 95%)"
      stroke="hsl(172 45% 9%)"
      strokeWidth="1"
      aria-hidden
    >
      <path d="M5.5 2.5l13 8.9-6.1.9 3.4 6.8-2.9 1.4-3.3-6.7-4.1 4.1z" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The signature moment: press the real hotkey (Ctrl+Alt+\) anywhere on this
 * page and the overlay simulation summons at your cursor, just like the app.
 * Everything is client-side sample data.
 */
export function DemoScene() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLSpanElement>(null);
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const injecting = useRef(false);
  const busy = useRef(false);
  const resetTimer = useRef(0);

  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [filling, setFilling] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [flash, setFlash] = useState<'user' | 'pass' | 'both' | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DEMO_ITEMS;
    return DEMO_ITEMS.filter((i) => `${i.name} ${i.username}`.toLowerCase().includes(q));
  }, [query]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  // Track the pointer so the overlay can be summoned "at the cursor",
  // mirroring the app's cursor-anchored positioning with flip + clamp.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      mouse.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const summon = useCallback((x: number, y: number) => {
    const rect = sceneRef.current?.getBoundingClientRect();
    let left = x + 18;
    let top = y + 18;
    if (rect) {
      left = Math.max(Math.max(8, rect.left), Math.min(left, rect.right - OVERLAY_W - 8));
      const below = rect.bottom - OVERLAY_H - 8;
      if (top > below) top = Math.max(rect.top, y - OVERLAY_H - 18);
    }
    setQuery('');
    setSelected(0);
    setPos({ left, top });
    setOpen(true);
  }, []);

  const summonAtCursor = useCallback(() => {
    if (busy.current) return;
    const m = mouse.current;
    const rect = sceneRef.current?.getBoundingClientRect();
    const inside =
      m && rect && m.x >= rect.left && m.x <= rect.right && m.y >= rect.top && m.y <= rect.bottom;
    if (inside && m) {
      summon(m.x, m.y);
      return;
    }
    const c = cursorRef.current?.getBoundingClientRect();
    if (c) summon(c.left + c.width / 2, c.top + c.height / 2);
  }, [summon]);

  // The app's real default hotkey, live on this page. Match on both `code`
  // and `key`: virtual keyboards and some event synthesizers omit `code`.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isBackslash = e.code === 'Backslash' || e.key === '\\';
      if (e.ctrlKey && e.altKey && isBackslash) {
        e.preventDefault();
        summonAtCursor();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [summonAtCursor]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  // Click anywhere outside the overlay dismisses it, like the real one.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-overlay-sim]')) close();
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  const inject = useCallback(async (item: DemoItem, action: FillAction) => {
    if (injecting.current) return;
    injecting.current = true;
    const u = action === 'password' ? '' : item.username;
    const p = action === 'username' ? '' : item.password;
    setFlash(action === 'password' ? 'pass' : action === 'username' ? 'user' : 'both');
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setUsername(u);
        setPassword(p);
      } else {
        for (let i = 0; i <= u.length; i++) {
          setUsername(u.slice(0, i));
          await sleep(14);
        }
        for (let i = 0; i <= p.length; i++) {
          setPassword(p.slice(0, i));
          await sleep(20);
        }
      }
      window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => {
        setUsername('');
        setPassword('');
        setFlash(null);
      }, 4500);
    } finally {
      injecting.current = false;
    }
  }, []);

  const fill = useCallback(
    (item: DemoItem, mods: KeyMods) => {
      if (busy.current) return;
      busy.current = true;
      const action = actionFor(item, mods);
      setFilling(true);
      window.setTimeout(() => {
        setFilling(false);
        setOpen(false);
        setQuery('');
        busy.current = false;
        void inject(item, action);
      }, 550);
    },
    [inject]
  );

  return (
    <div ref={sceneRef} className="relative mx-auto mt-16 max-w-3xl">
      {/* The target app: a browser window with a sign-in form. */}
      <div className="border-hairline bg-surface overflow-hidden rounded-lg border">
        <div className="border-hairline flex items-center gap-3 border-b px-4 py-3">
          <div className="flex gap-1.5" aria-hidden>
            <span className="border-hairline h-2.5 w-2.5 rounded-full border" />
            <span className="border-hairline h-2.5 w-2.5 rounded-full border" />
            <span className="border-hairline h-2.5 w-2.5 rounded-full border" />
          </div>
          <div className="bg-canvas text-body mx-auto flex items-center gap-1.5 rounded-md px-3 py-1 font-mono text-xs">
            <Lock className="h-3 w-3" aria-hidden />
            acme.example/login
          </div>
          <div className="w-14" aria-hidden />
        </div>
        <div className="px-6 py-10 sm:px-12 sm:py-12">
          <form
            className="mx-auto w-full max-w-[240px] space-y-4"
            onSubmit={(e) => e.preventDefault()}
          >
            <p className="text-ink text-center text-sm font-medium">Sign in to continue</p>
            <input
              aria-label="Username (demo target)"
              placeholder="Username"
              value={username}
              readOnly
              className={cn(
                'border-hairline bg-canvas text-ink placeholder:text-body/60 h-9 w-full rounded-md border px-3 text-sm transition-shadow',
                flash === 'user' && 'ring-teal/70 ring-2',
                flash === 'both' && 'ring-teal/70 ring-2'
              )}
            />
            <input
              aria-label="Password (demo target)"
              type="password"
              placeholder="Password"
              value={password}
              readOnly
              className={cn(
                'border-hairline bg-canvas text-ink placeholder:text-body/60 h-9 w-full rounded-md border px-3 text-sm transition-shadow',
                flash === 'pass' && 'ring-teal/70 ring-2',
                flash === 'both' && 'ring-teal/70 ring-2'
              )}
            />
            <button
              type="submit"
              className="bg-elevated text-ink hover:bg-selected h-9 w-full rounded-md text-sm font-medium transition-colors"
            >
              Sign in
            </button>
          </form>
        </div>
      </div>

      {/* The stand-in cursor — where the overlay lands when the real pointer
          is elsewhere or you are on a touch device. */}
      <span
        ref={cursorRef}
        aria-hidden
        className="pointer-events-none absolute top-[44%] right-[24%] block"
      >
        <CursorGlyph />
      </span>

      <div className="mt-6 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={summonAtCursor}
          className="border-hairline bg-surface text-body hover:text-ink flex items-center gap-2.5 rounded-full border px-4 py-2 text-sm transition-colors"
        >
          Try it — press
          <span className="flex gap-1">
            <Keycap>Ctrl</Keycap>
            <Keycap>Alt</Keycap>
            <Keycap>\</Keycap>
          </span>
          or click here
        </button>
        <p className="text-body/70 text-xs">
          A live simulation with sample data — nothing leaves this page.
        </p>
      </div>

      {open && pos && (
        <OverlaySim
          left={pos.left}
          top={pos.top}
          items={filtered}
          query={query}
          onQuery={setQuery}
          selected={selected}
          onSelected={setSelected}
          onEnter={(mods) => {
            const item = filtered[selected];
            if (item) fill(item, mods);
          }}
          onPick={fill}
          onClose={close}
          filling={filling}
        />
      )}
    </div>
  );
}
