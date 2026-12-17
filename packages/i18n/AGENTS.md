# i18n package contract

`packages/i18n` holds the game's interface text: the locale choice and formatting (`index.ts`), one
catalogue per language (`en.ts` gives the shape, `catalogs/` its parts per surface) and the in-game
Knowledge articles (`knowledge/<locale>/`, typed by `knowledge/article.ts`). The map editor's
catalogues live with the editor in `packages/editor-ui/src/i18n/`. The root
[`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- Text and locale rules only: no DOM control, content or app import. The locale choice reads the
  browser's languages and marks the page's `lang`; `@open-northland/data` gives the language list.
- The app loads each locale's Knowledge articles through its own dynamic import
  (`packages/app/src/hud/knowledge/articles.ts`), so every language stays a chunk of its own.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`.
