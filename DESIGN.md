# DESIGN.md — Deskwarden design language

One design system for the Tauri app (`src/`) and the website (`site/`). The token
source of truth is `src/styles/theme.css`; the site mirrors its `.dark` values
(see the token map in `site/src/styles/site.css`).

External references, in order of influence:

- **Raycast** — "the marketing page is an extended product screenshot": one
  continuous dark canvas, hairline borders, no shadows, the real overlay UI as
  the hero, keycap glyphs, one restrained signature moment.
- **Warp** — typographic restraint, terminal credibility, mono accents.
- **Ollama** — CLI-first install patterns, plain-spoken privacy strip.

## Principles

1. **The product is the ad.** Show the real overlay UI (real tokens, real copy,
   real key bindings). No illustration filler, no abstract gradients.
2. **Restraint is trust.** The audience hands over passwords; the design must
   behave like a security tool — calm, precise, quiet. Teal budget is exactly
   four uses: primary CTA, overlay selection, focus ring, link hover.
3. **One token set.** The site imports the app's dark-theme values verbatim.
   Site-only renames (`canvas`, `surface`, `elevated`, `selected`, `hairline`,
   `ink`, `body`, `teal`) map 1:1 onto app tokens; no new colors exist.
4. **Speak keyboard.** Every shortcut renders as a keycap component. Copy is
   terse, verb-first, technical — the app's own locale strings are the tone
   reference ("Search vault items…", "↑↓ select · Enter password · …").
5. **One signature moment.** The interactive summon demo in the hero is the
   page's only "wow". Everything else stays quiet.

## Polarity

Dark-only, end to end (`hsl(172 45% 9%)` canvas from the app's dark theme).
No light variant, no theme toggle on the site. Depth comes from the surface
ladder, never from drop shadows or gradient washes.

## Token map (site ← app `.dark`)

| Site token | Value              | App token                    |
| ---------- | ------------------ | ---------------------------- |
| `canvas`   | `hsl(172 45% 9%)`  | `--color-background`         |
| `surface`  | `hsl(172 40% 12%)` | `--color-card`               |
| `elevated` | `hsl(172 30% 16%)` | `--color-muted`              |
| `selected` | `hsl(172 30% 18%)` | `--color-secondary`          |
| `hairline` | `hsl(172 30% 22%)` | `--color-border`             |
| `ink`      | `hsl(170 30% 95%)` | `--color-foreground`         |
| `body`     | `hsl(170 15% 65%)` | `--color-muted-foreground`   |
| `teal`     | `hsl(172 75% 45%)` | `--color-primary`            |
| `teal-ink` | `hsl(172 45% 9%)`  | `--color-primary-foreground` |

## Typography

- **Inter Variable** everywhere; display tier `600` with `-0.02em` tracking,
  body `400`. Inter is also the app font — this is non-negotiable for
  continuity.
- **Mono** (`Cascadia Code → Cascadia Mono → Consolas → ui-monospace`) is a
  first-class voice: keycaps, section eyebrows, the security pipeline, the
  address bar in the demo scene. Cascadia is the Windows terminal font — a
  deliberate nod to the audience. No webfont is loaded for it.
- Scale: hero `text-5xl/6xl`, section h2 `text-3xl/4xl`, body `text-sm/lg`,
  captions `text-xs/[13px]`.

## Signature components

- **Keycap** (`.keycap`): mono 12px on a faint two-stop gradient with a 1px
  hairline and inset key lip — the only gradient allowed in the system.
- **Overlay simulation** (`site/src/components/OverlaySim.tsx`): a 1:1
  restatement of the real overlay — search box with bottom hairline, vault
  rows (icon + name + username + ★), status bar reading `Vault` on the left
  and the real navigation hint on the right. Square corners, like the
  frameless 420×400 window. Square. Not rounded. This fidelity is deliberate.
- **Hairline-ruled grids**: feature and step layouts use 1px rules and
  generous gutters instead of boxed cards (see `.feature-grid`,
  `.steps-grid`).

## Landing page architecture (`site/`)

1. **Nav** — 56px, transparent until scroll, wordmark + anchors + GitHub star
   - the one persistent teal Download button.
2. **Hero** — "Summon your vault. Anywhere." (ink color, never gradient or
   teal text), subcopy, Download + View source, trust caption
   (`MIT · Windows 10/11 · Needs the Bitwarden CLI`).
3. **Demo scene** (inside hero) — a browser-window mock with a sign-in form;
   pressing the app's real default hotkey `Ctrl+Alt+\` anywhere on the page
   summons the overlay simulation at the cursor (flip + clamped like
   `overlay/position.rs`). Full real key bindings: type-to-filter, ↑↓, ⏎
   password, Ctrl+⏎ both, Alt username, Esc close. Filling shows the real
   "Filling…" progress state, then typewriter-injects into the form. Touch
   fallback: the pill summons at the stand-in cursor. All sample data.
4. **How it works** — three hairline columns, mono ordinals `01/02/03`.
5. **Features** — 2×3 hairline-ruled grid, lucide icons at `h-4 w-4` in muted
   color, six facts sourced from the specs (no invented features).
6. **Security** — mono pipeline diagram (`bw.exe → session key → SendInput`)
   plus four verifiable bullets and a source link. The trust core.
7. **Open-source band** — single surface-tinted strip.
8. **FAQ** — native `<details>`, hairline dividers, honest answers only.
9. **Final CTA** — "Ready at your cursor." echoing the hero.
10. **Footer** — links, `MIT © 2026 Deskwarden Contributors`, and the
    "Not affiliated with Bitwarden, Inc." disclaimer.

## Motion

- Overlay pop: `scale(0.96) → 1` over 150ms (mirrors the app's `scaleIn`).
- Scroll reveals: 400ms fade + 10px rise, once per section.
- Everything respects `prefers-reduced-motion` by falling back to static.
- Nothing else moves. No parallax, no marquee, no cursor trails.

## Do

- Reuse app values; when a new surface is needed, take the next rung of the
  surface ladder, not a new color.
- Keep one solid teal CTA per viewport.
- Use keycaps for every shortcut mention.
- Keep copy in the app's locale voice — terse, technical, no exclamation marks.

## Don't

- No light mode on the site. No drop shadows. No gradient fills (keycap
  gradient excepted).
- No gradient-text headlines, teal headlines, glassmorphism blobs, 3D
  decorations.
- No fake social proof: no "trusted by" logo walls, no invented testimonials,
  no pricing tables, no winget/commands that don't exist yet.
- No rounded card grids for features — hairline rules instead.
- Don't break overlay fidelity: square corners, real status strings, real key
  bindings.
