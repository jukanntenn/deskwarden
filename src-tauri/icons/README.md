# Deskwarden icons

Generated with the official Tauri CLI from the repository root:

```bash
pnpm tauri icon deskwarden.png --output src-tauri/icons
```

`deskwarden.png` (2048x2048, transparent background) is the source artwork. It
sits at the repository root but is deliberately **not committed** — a 16 MB
source would bloat the history, and the generated set below is what the build
actually consumes. Drop the source file back at the repo root and re-run the
command above whenever the artwork changes; never hand-edit the generated
files.

| File                                | Used for                                                |
| ----------------------------------- | ------------------------------------------------------- |
| `icon.ico` (16/24/32/48/64/256)    | Windows exe icon, title-bar icon, NSIS installer icon   |
| `icon.icns`                         | macOS bundle icon                                       |
| `32x32.png`                         | tray / small raster, web favicon                        |
| `64x64.png`                         | medium raster                                           |
| `128x128.png`                       | standard raster                                         |
| `128x128@2x.png` (256x256)          | retina / high-dpi raster                                |
| `icon.png` (512x512)                | large raster                                            |
| `StoreLogo.png`, `Square*Logo.png` | MSIX (Windows Store) assets                           |

The `bundle.icon` list in `tauri.conf.json` follows the official Tauri
template: `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`,
`icon.ico`. The first `.ico` entry is the icon embedded into the executable
by `tauri-build`, so it drives the taskbar and the window title bar.

iOS and Android sets are intentionally not generated — Deskwarden is a
Windows-only desktop app.
