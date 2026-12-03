# Map versions and the readable maps folder

Working plan of branch `feat/map-versions`. It is deleted in the commit that completes the last
stage; a landed stage's section is removed and its row in the status table updated.

## Goal

An author keeps one working copy of a map and makes named, immutable versions of it ("4.0",
"4.0.1"). The editor also keeps automatic versions so that a bad session, a restore or a format
migration never destroys the only copy. A version says which release and map format it was made
with. Players pass map zips to each other by hand; the game recognizes a newer version of a map it
already has. On desktop the player's maps live in a folder a person can read and edit.

Out of scope, but not to be blocked: uploading a version to the map API. A version already carries
what an upload needs (stable map id, revision, deterministic zip).

Not wanted: branches, merging, version diffing, enforced semver, notes on versions.

## Decisions

Decided by the owner. Reopen one only when the code makes it unworkable.

| Topic | Decision |
| --- | --- |
| What a version is | Exactly the editor's export zip, assets included, immutable, attached to its map (same map id). Not a map of its own in any list |
| Save against version | Autosave changes the working copy. A version is made on purpose ("Name version") or automatically |
| Version field | In the map file, optional: a free-text label plus the `identity.revision` at which it was given, so the game shows "4.0 + changes" after later edits. The editor suggests the next number. The game shows the label in the map list and the lobby and never branches on it |
| JSON form | One canonical form everywhere (disk, zip, browser store, generated content): indented by two spaces. Measured on 227 generated maps with plain `JSON.stringify(_, null, 2)`: +13 % uncompressed, about +1 % compressed, since terrain rows dominate and do not change |
| Automatic versions | One mechanism with a reason in the file name: first change of an editing session, before a restore, before an import replaces the map, before a format migration. Keep the last 5 per map, plus the newest one of each older format |
| Manual versions | Never pruned by the game; the panel shows their size |
| Restore | First keeps the current state as an automatic version. The revision only grows. The label follows the restored content |
| Failure | A failed automatic version before a restore or an import blocks that operation. A failed session version warns and autosave continues |
| Import of a map already held | Same map id: newer, older, identical or "another copy of the same revision", by `identity.revision` and a digest of the canonical documents. Ask before replacing; always offer "keep both" (today's copy under a new id). Warn that saved games stop loading only when the rules fingerprint differs |
| Desktop folder | `Maps/` in the game's profile directory, with an "Open maps folder" button in the editor's map list |
| Folder names | Fixed names are English (`Versions`, `Auto`). A map's folder takes its title in the map's own language and is renamed when the title changes |
| Dropped content | A zip or a map folder a person puts into `Maps/` is loaded. A zip is played in place, read-only; editing it unpacks it and moves the zip into the new folder's `Versions/` |
| Downloaded and converted maps | Stay in the internal store, renamed from `maps` to `installed-maps` (`Maps` and `maps` are one folder on Windows and macOS). Editing one makes a copy in `Maps/`, as today |
| Bin on desktop | The system trash (`shell.trashItem`) for a deleted map and for pruned automatic versions. No `Bin/` folder and no expiry there. The browser keeps its in-app bin |
| Browser | Same documents and the same zips in IndexedDB, with a Download button. No folders, no hand edits |
| Compatibility | None owed: 0.9.0 is not released and nobody uses the editor. Change format 1 in place, regenerate fixtures, replace the desktop layout without carrying the old one over |

## Target desktop tree

```
<userData>/
  Maps/
    Wielka Kolonizacja/                 working copy: loose files named as inside the zip
      <id>.meta.json  <id>.terrain.json  <id>.script.json  <id>.texts.json
      <id>.briefing.json  <id>.editor.json  <id>.asset-<hex>.png
      Versions/
        Wielka Kolonizacja 4.0.zip
        Auto/
          2026-12-03 14-05 session.zip
          2026-12-03 15-20 before restore.zip
    Mapa od kolegi.zip                  dropped zip
  installed-maps/                       downloaded and converted maps: installed.json + files/<uuid>/
```

An unpacked zip is a working copy and a zipped folder is a map.

## Stages

| Stage | Ships | Status |
| --- | --- | --- |
| 0 | Version field in the meta document; indented canonical form; fixtures and docs regenerated | not started |
| 1 | Versions in browser and desktop on today's stores: manual, automatic, restore, the editor's versions panel; the kept-copy mechanism removed | not started |
| 2 | Import keeps id and revision; the comparison as a pure function; the replace question and the saved-games warning | not started |
| 3 | The `Maps/` folder store on desktop: loose files, dropped zips and folders, scan, hand-edit detection, system trash, "Open maps folder" | not started |

Stage 3 is the riskiest and benefits only desktop, so it comes last. Stages 1 and 3 do not fight as
long as versions are separate zips keyed by map id; stage 3 then only moves them.

### Stage 0

- Meta document (`packages/map-format/src/meta.ts`, strict schema): optional
  `identity.version { label, revision }`, label 1..64 characters. Setting the label is a meta change
  and so bumps the revision; record the revision of that save, not the one before it.
- `packages/map-format/src/canonical.ts` writes the indented form. Readers already accept any
  whitespace; fingerprints hash parsed documents. Check the size on the largest converted map.
- Regenerate `packages/map-format/test/fixtures/v1/` and update `docs/formats/MAP-FORMAT.md`.
- Branch `refactor/map-format-freeze` (another worktree) touches the same format; check its state
  before starting and rebase on what has landed.

### Stage 1

- One function makes a version of a map with a reason. A version is the export zip
  (`@open-northland/map-import/map-zip`), which describes itself: label from the meta field, release
  and format from the version envelope, date and revision from `identity`.
- Versions are not map-file suffixes: both stores read every file of a map on each serve
  (`packages/app/src/content/map-source/storage.ts`, `packages/desktop/src/maps/store.ts`), so each
  play would load every zip. Browser: a separate IndexedDB object store keyed by map id and name,
  outside the eviction budget. Desktop: plain zips keyed by map id, outside the manifest.
- Delete the kept-copy mechanism (`packages/app/src/content/map-source/kept-copy.ts`, the kept-copy
  suffixes in `packages/map-format/src/files.ts`): no format step exists yet, so no such copy exists
  anywhere, and its zips held documents without assets.
- Browser quota: an asset is up to 24 MiB, so a failed write must surface as the failure rule says.
- Versions panel in the editor: list with label, date, release, format, size and kind; make, restore,
  open as a separate map, export, delete.

### Stage 2

- Today `importMapZip` / `storeNewMap` (`packages/app/src/editor/library/zip.ts`) always copy under a
  new id through `copyAsEditorMap`, and the format resets `identity.revision` to 1 on import
  (`docs/formats/MAP-FORMAT.md`, "Meta document"). Import keeps both when nothing collides; update
  that line. Keep `withoutSiege` for every zip from outside.
- The comparison is a pure function, files in and verdict out, reused by stage 3 for dropped zips.
- Two people editing copies of one map cannot be told apart by revision. The question therefore
  shows both labels, revisions, saved dates and authors.
- Export bumps the revision first when the content differs from what that revision last held, so two
  contents never share a revision.

### Stage 3

- Disk is the truth. The manifest becomes a cache that may be thrown away: today's record plus size
  and mtime per file. Scan at start, when the map list is shown, and stat before opening a map. The
  scanner skips `*/Versions/**` and applies the native-pick rules to dropped files (size limits, no
  symlinks; `packages/desktop/AGENTS.md`).
- Unreadable content is listed with file, reason and, for JSON, the line; the game never deletes it
  or writes into it. A second place holding the same map id shows on the existing unreadable card
  with "same map as X"; one winner is played, a folder before a zip.
- Saving loose files: write each to a temporary name, flush, write `.saving.json` naming the targets,
  rename, delete the journal; roll forward at start. One function, not a transaction layer.
- Hand edits: a save compares only the meta revision today (`readStored` and the retry in `save`,
  `packages/app/src/editor/save/serve.ts`), which a hand edit does not change, so it would be
  overwritten silently. Base the store's record revision on a digest of the documents so `update`
  answers `changed`; the editor's existing "changed" refusal (`saveAsNew`, `openStored`) is the UI.
- Folder name: title in the map's language, NFC, without `<>:"/\|?*`, control characters, leading
  dots, trailing dots and spaces and Windows device names, cut at about 60 characters; the same for
  labels in version file names. A collision takes " (2)". Rename at editor close, only when the
  folder still has the name generated from the title at open; a refused rename is retried at the
  next close. Map ids reach 128 characters, so keep the tree shallow for the 260-character limit.
- The internal store is located only in `packages/desktop/src/paths.ts`.
- "Open maps folder": the page asks, the shell resolves the path (`shell.openPath`, as the unreadable
  maps button does); no path reaches the page.

## Orchestration

One subagent per bounded step, each committing on this branch and reporting in at most 15 lines.
Review each stage's diff with one independent reviewer before the next stage starts. Gates and
previews follow `docs/TESTING.md` and `docs/DEVELOPMENT.md`. Nothing is integrated into `main`
without the owner naming this branch.
