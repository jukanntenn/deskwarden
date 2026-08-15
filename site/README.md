# Deskwarden website

The landing page for Deskwarden. React 19 + Vite 8 + Tailwind 4, sharing the
app's dark-theme tokens (see `DESIGN.md` for the design language).

## Develop

From the repo root (pnpm workspace):

```bash
pnpm --filter deskwarden-site dev   # http://localhost:5174
```

## Build

```bash
pnpm --filter deskwarden-site build   # outputs site/dist
```

`vite.config.ts` sets `base: '/deskwarden/'` for the GitHub Pages project
site. Change to `'/'` when a custom domain is attached.

## Deploy

`.github/workflows/site.yml` builds and publishes `site/dist` to GitHub Pages
on pushes to `main` that touch `site/**` (or via workflow dispatch). Pages
must be enabled with the "GitHub Actions" source in repository settings.
