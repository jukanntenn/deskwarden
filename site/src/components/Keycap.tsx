interface KeycapProps {
  children: string;
  title?: string;
}

/** Keyboard glyph — the site's recurring typographic motif. */
export function Keycap({ children, title }: KeycapProps) {
  return (
    <kbd className="keycap" title={title}>
      {children}
    </kbd>
  );
}
