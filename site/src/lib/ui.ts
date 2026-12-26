export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Mirrors the app's button vocabulary (components/ui/button.tsx, dark theme). */
export const button = {
  primary:
    'inline-flex h-11 items-center gap-2 rounded-lg bg-teal px-5 text-sm font-medium text-teal-ink transition-opacity hover:opacity-90',
  ghost:
    'inline-flex h-11 items-center gap-2 rounded-lg border border-hairline px-5 text-sm text-ink transition-colors hover:bg-elevated/60',
  small:
    'inline-flex h-8 items-center gap-2 rounded-md bg-teal px-3 text-sm font-medium text-teal-ink transition-opacity hover:opacity-90',
} as const;
