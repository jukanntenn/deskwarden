import { useEffect, useRef } from 'react';
import { Globe, Key, Mail, Search } from 'lucide-react';

import type { DemoItem } from '../lib/data';
import { cn } from '../lib/ui';

const ICONS = { globe: Globe, mail: Mail, key: Key } as const;

export interface KeyMods {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

interface OverlaySimProps {
  left: number;
  top: number;
  items: DemoItem[];
  query: string;
  onQuery: (value: string) => void;
  selected: number;
  onSelected: (index: number) => void;
  onEnter: (mods: KeyMods) => void;
  onPick: (item: DemoItem, mods: KeyMods) => void;
  onClose: () => void;
  filling: boolean;
}

/**
 * A faithful 1:1 restatement of the real overlay (src/overlay/): search box
 * with bottom hairline, vault rows, status bar with the real navigation hint.
 * Square corners — the actual overlay window is a crisp frameless panel.
 */
export function OverlaySim({
  left,
  top,
  items,
  query,
  onQuery,
  selected,
  onSelected,
  onEnter,
  onPick,
  onClose,
  filling,
}: OverlaySimProps) {
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    rowRefs.current[selected]?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div
      data-overlay-sim
      role="dialog"
      aria-label="Deskwarden quick-fill demo"
      className="pop-in border-hairline bg-surface text-ink fixed z-50 flex max-h-[380px] w-[420px] max-w-[calc(100vw-1.5rem)] flex-col border"
      style={{ left, top }}
    >
      <div className="border-hairline flex items-center gap-2 border-b px-3 py-2">
        <Search className="text-body h-4 w-4 shrink-0" />
        <input
          autoFocus
          type="text"
          value={query}
          aria-label="Search vault items"
          placeholder="Search vault items…"
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onSelected(Math.min(selected + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              onSelected(Math.max(selected - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              onEnter({ ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey });
            }
          }}
          className="text-ink placeholder:text-body w-full bg-transparent text-sm focus-visible:outline-none"
        />
      </div>
      <div className="oscroll max-h-[280px] overflow-y-auto py-1">
        {items.map((item, i) => {
          const Icon = ICONS[item.icon];
          return (
            <button
              key={item.name}
              type="button"
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
              onClick={(e) =>
                onPick(item, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey })
              }
              onMouseEnter={() => onSelected(i)}
              className={cn(
                'flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors',
                i === selected ? 'bg-selected' : 'hover:bg-selected/60'
              )}
            >
              <Icon className="text-body h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="text-ink block truncate font-medium">{item.name}</span>
                {item.username && (
                  <span className="text-body block truncate text-xs">{item.username}</span>
                )}
              </span>
              {item.favorite && <span className="text-body text-xs">★</span>}
            </button>
          );
        })}
        {items.length === 0 && (
          <p className="text-body px-3 py-6 text-center text-sm">No matching items</p>
        )}
      </div>
      <div className="border-hairline text-body flex items-center justify-between border-t px-3 py-1.5 text-xs">
        <span>Vault</span>
        <span className="hidden sm:inline">
          ↑↓ select · Enter password · Ctrl+Enter user+pass · Esc close
        </span>
        <span className="sm:hidden">⏎ password</span>
      </div>
      {filling && (
        <div className="bg-surface/95 text-ink absolute inset-0 flex items-center justify-center gap-3 text-sm">
          <span>Filling…</span>
          <span className="bg-elevated h-0.5 w-24 overflow-hidden rounded">
            <span className="fillbar bg-teal block h-full" />
          </span>
        </div>
      )}
    </div>
  );
}
