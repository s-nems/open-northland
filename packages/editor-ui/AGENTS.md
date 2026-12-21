# Map editor interface contract

`packages/editor-ui` is the map editor's browser and desktop interface over
[`@open-northland/editor`](../editor/AGENTS.md), which owns the map model, undo steps, checks and
save rules. The root [`AGENTS.md`](../../AGENTS.md) applies. Paths below are relative to `src/`.

## Boundary

- It builds on `@open-northland/world-view` and the packages below it, `@open-northland/editor`,
  `editor-agent`, `map-import` and `map-format`, never on the app. What it needs of the app comes as
  arguments: `entry.ts` takes the way to swap entries and the presentation pack.
- The app reaches it through two exports, both loaded lazily: `./entry` (the app's
  `entries/editor.ts`) and `./map-file/menu-import` (the menu's import of a map in the map format).
  `biome.json` refuses any other importer in the app; `scripts/test/first-download.test.mjs` fails
  when the menu's or a match's first download carries a module or stylesheet of this package.
- `view/world/` is the only `Simulation` host here (`biome.json`).
- Log and draw small icons as the [platform](../platform/AGENTS.md#logging) and
  [UI](../ui/AGENTS.md#small-icons) contracts say.

## View, scopes and addressing

- `view/bridge.ts` is the sole path from the map model to the view. No stage draws the map itself:
  tools write the model and draw only overlays (`brush/`, and `layers/index.ts` bounded to the
  visible viewport).
- A resize rebuilds the view over the same model, history and saves; a failed build rolls the step
  back (`view/reopen.ts`).
- The preview world (`view/world/`) never plays or steps; its script loader skips rules with empty
  fields so an invalid map still shows its placed units.
- Every stage edits the view's active scope (main map or `?submap=`); following a link or undoing a
  step in another scope opens that scope (`ShellLanding`).
- Every surface that reports validation issues reads the same `check/` rows.
- Only the live session carries the return state from „Zagraj” (`editorReturn`). Menu and match code
  build editor URLs solely through `address/editor-address.ts` in `@open-northland/client-shell`.
- `?editor&new=…` is treated as untrusted URL input and stored only on first save. A picture map's
  address does not survive reload. First-screen pictures render at runtime from content and are
  never shipped.

## Saves and library („Moje mapy”)

- `save/` is the sole write path into the map library, using the store's `install` and `update` (on
  desktop over `desktopMapsPort`, because workers do not see `window.desktop`).
- A refused save (`SaveFailure`) leaves the stored map intact and the open map unsaved; concurrent
  changes (`changed`) are never overwritten. A retry after `changed` proceeds only over the
  documents last read; a session's first save over a store revision different from the one it opened
  at proceeds only when `documentsKey` still matches the opened documents (such as after a bin
  restore; on desktop a record's revision follows the folder's files, so an external edit answers
  `changed`). Closing a stored map notifies the shell so it can rename the folder to the current
  title.
- „Wczytaj z pliku” and „Wczytaj folder” here and in the map catalogue take the same files: an
  original-format map converts, anything else is read as a map in the map format
  (`map-file/own-map.ts`, which the menu loads lazily through `map-file/menu-import.ts`).
- First save goes through `installNew` and never replaces an existing map. A loaded zip or folder keeps
  its map id only when `isEditorMapId` holds and it is not the unsaved open map's id; replacing a
  stored map under that id requires confirmation (`map-file/held-dialog.ts`) and an automatic
  version backup first (blocking the replace on backup failure). Downloads and conversions are never
  replaced.
- Autosave never runs during a stroke, drag, held editor, typing, another save, or on an unsaved
  copy.
- Exporting unsaved changes allocates the next revision for the editing session (`taken`,
  `pastHandedOut`) so later saves or exports advance past it; reloading forgets the export and
  reports the two copies `diverged`.
- „Moje mapy” (`library/`) lists from store records alone and reads of a map's files only its
  picture, once its card is scrolled into view (`library/card-pictures.ts`). It writes at the displayed
  revision so two windows cannot silently undo each other. On desktop „Usuń” sends the map folder to
  the system trash after confirmation; where the system's trash refuses it (as the Flatpak portal
  does with folders) the map goes into the library's bin, which then shows and restores it as in the
  browser, and the view exposes opening `mapsFolder`.
- Every map list asks the desktop shell to scan its maps folder first (`scannedMapsFolder`). A
  zip-held map offers „Zagraj” (`playInPlace`) and „Edytuj” (which unpacks first). The editor never
  opens a zip-held map directly (`editorOpening`): editing URLs (including „Otwórz w edytorze”)
  unpack first, while play or post-match return URLs open the library. Unusable folder entries are
  listed untouched by name with their reason (`library/folder-problem.ts`), opening the first screen
  on the library when present, and re-render when records rebuild behind the view (`relisted`).

## Versions

- A version (`versions/`) is an immutable export zip with a free-text label and optional description
  (`identity.version`), with no branches, merges or diffs. It is stored by map id outside the map
  store: in IndexedDB (`versions`, `version-files`, lifted via `VERSION_RECORD_STEPS`) on the web,
  and as zip files inside the map's folder on desktop. Map serving and web storage budgets ignore
  versions. Versions follow their map into the bin or system trash (or the shell's own trash) and
  leave only when the map leaves the store; pruning (`prunedVersions`) removes automatic versions
  only.
- The first save of a session that overwrites a stored map backs up the prior stored state as an
  automatic version first (reporting failure without blocking the save). „Zapisz wersję”
  (`nameVersion`) is a save with label and description, never an undo step. Reusing an existing
  label (`sameVersionLabel`) prompts unless bytes and description match; „Zastąp” deletes older
  named versions of that label only after the new one is stored, reporting any deletion failure.
- Restoring (`versions/restore.ts`, in the library worker) backs up the stored map as an automatic
  version first (blocking on failure), writes the chosen version back under the same id, reports
  what was kept with a way back, and reopens the map. A stored map opened without a terrain preview
  writes that preview alone once drawn, without creating a session version. `versions/panel.ts`
  operates on `MapVersions` (`versions/stored-map.ts`): `versions/open-map.ts` in the editor (saves
  named versions and flushes before restore) and `library/versions.ts` in „Moje mapy” (no editor
  save).
- A save that migrates a stored map to a newer format requires keeping the unlifted files as an
  automatic version first (`keepBeforeMigration`); otherwise the save refuses with
  `migrationNotKept` and the map stays readable in its older format.

## Saved fragments

- A fragment („Zapisane fragmenty” of „Zaznacz”) is the zip of a map that carries one copied region
  (`@open-northland/editor` `terrain/region/fragment.ts`), kept in `fragments/` outside the map store:
  IndexedDB `open-northland-fragments` in both builds, a record of what the list shows (lifted via
  `FRAGMENT_RECORD_STEPS`), the zip and the picture apart. No map names a fragment and a paste leaves no
  link to it.
- The list reads records and pictures only; a zip is read when its card is pressed, against the running
  content's names, an older map format lifted. A record this build does not read stays stored and
  listed as such, its file still written out.
- A card puts its region in the tab's clipboard and starts the paste of „Zaznacz”; nothing else pastes.
- „Zapisz do pliku” hands out the stored zip as one `.fragment` file (`FRAGMENT_FILE_EXTENSION`);
  „Wczytaj z pliku” takes that or the `.zip` of any map and stores its main map anew as a carrier,
  without the file's sub-maps, script and assets. The list scrolls within itself, never the tool's panel.
- „Usuń” removes at once with „Cofnij” in the toast, which puts the very files back.

## Icon buttons

An action every row or card of a list repeats, and an author reads at a glance, is an icon alone:
`iconButton` (`controls/icon-button.ts`) with its name as the tip and the screen reader's label.
`GLYPH.bin` deletes a stored thing, `GLYPH.close` takes an entry off a form, and the one removing
icon of a row stands apart at its end (`REMOVING`). A panel's main action, an action whose label says
a state, and one no glyph reads as, keep their words. An icon at work pulses (`aria-busy`) and is
named by what it does.

## Editor AI agent

- Agent tools (`agent/`) place onto the view's world only when it reflects current documents
  (`view/world/documents.ts`); off-view scopes build a dedicated worker world, one scope at a time.
  Agent writes wait while the player holds open state (history group, dialog, typing, pressed
  pointer, held editor) or while a view is building, and refuse if still blocked.
- Agent writes are ordinary steps in the map's single history. The page tracks recent calls and an
  in-memory rollback anchor (`agent/activity.ts`, `agent/anchor.ts`: the state before the first
  agent step since switching on, opening the map, rolling back, or manually undoing all agent
  steps). The AI popover undoes to the anchor in one gesture (intervening player steps included),
  and „Przywróć” redoes the batch.
- Client instructions in `agent-panel/clients.ts` follow each client's current documentation for a
  local Streamable HTTP server; stdio-only clients get a tab only when served by the desktop proxy
  (Claude Desktop extension). Browser builds state that connecting requires the desktop version.

## Stage interface rules

- `Esc` unwinds only the innermost active layer (`shell/keys.ts`): focused control, then popover or
  armed pick, then active tool, finally the menu.
- A refused action mutates nothing and shows its reason at the control or cursor, not only in
  Sprawdzenie.
- Removing an item still referenced elsewhere confirms in danger red defaulting to „Anuluj”
  (`startOn: 'cancel'`); unreferenced removals apply immediately with „Cofnij” in the toast.
- A form of Skrypty shows controls, not prose: what a thing, a section or a field means stands behind its
  „?” (`controls/explanation.ts`). Only what the author must act on (a refusal, a warning, an empty
  state) stays written out.
- Closing or leaving a control returns focus to its opener or the stage panel, never `document.body`.
- The settings of an armed tool stand in one card (`controls/tool-card/`) under a head naming it, in
  groups of one order: whose it is, its own properties, how it is placed or painted, where it acts.
  A new control joins the group it answers; a brush's size and shape come from `brush-rows.ts`.
- Undoing a step from another stage or scope opens that target and announces the jump.

## Folder layout

- `stages/`: `terrain/`, `objects/`, `players/`, `rules/`, `texts/`. `stages/rules/flow/` builds the
  shared „Przebieg” window shown over Reguły and Gracze, borrowing Reguły's rule form or Gracze's
  player detail (`stages/players/plan/host.ts`) and returning each to its stage.
- Shell and persistence: `shell/`, `menu/`, `first-screen/`, `sub-maps/`, `view/`, `brush/`,
  `layers/`, `save/`, `map-file/`, `uploads/`, `library/`, `versions/`, `fragments/`, `check/`.
- Cross-stage building blocks (kept outside individual stages): `controls/` (`controls/tool-card/`
  is the settings card of an armed tool, its rows and the brush rows Teren and Obiekty share),
  `units/`, `marks/`, `tints/` (shared vertex-tint palette), `reading/` (content and rule naming),
  `rule-lines/` (rule line editors and slot pickers shared with player plans), `agent/`,
  `agent-panel/`.
- Strings live in `i18n/<lang>/`; tests mirror `src/` under `test/` with shared helpers in
  `test/support/`. A test that also needs the app's entries, menu, scenes or real content stays in
  `packages/app/test/` (`real-content/editor/` holds the editor's real-content tier).
