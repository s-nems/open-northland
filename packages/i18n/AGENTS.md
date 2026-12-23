# i18n package contract

The game's interface text, the locale choice and the in-game Knowledge articles. The map editor's
catalogues are in `packages/editor-ui/src/i18n/`.

The app imports each language's Knowledge articles dynamically
(`packages/app/src/hud/knowledge/articles.ts`), so a player downloads one language. Do not re-export the
articles from an index here.
