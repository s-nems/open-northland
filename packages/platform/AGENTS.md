# Platform package contract

`packages/platform` holds the browser and shell facts below every other part of the client: URL
parameters (the `?debug=` flags in `debug-flags.ts`), IndexedDB, browser, hardware and WebGL probes, the desktop shell's bridge
(`desktop-bridge.ts` declares `window.desktop`), the build's version constants and the bounded log
ring (`log.ts`). The root [`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- No interface text, DOM control, content, world or app import: `@open-northland/i18n`,
  `@open-northland/ui`, `@open-northland/content`, `@open-northland/world`,
  `@open-northland/world-view` and `packages/app` build on this package, never the reverse.
- `build-version.ts` reads the constants `packages/app/vite.config.ts` defines; tests and unbundled
  runs read the fallbacks it names.
- `log.ts` stays DOM-free so headless tests and Node imports can log; browser-only facts for the
  diagnostics bundle live in `diag/` of `@open-northland/world-view`.
- Vite bundles this package from source: `exports` name `src/` for the dev server, the build and
  Vitest, and the compiled `dist/` only under the `node` condition (the app's benches).
