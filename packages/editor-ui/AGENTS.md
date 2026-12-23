# Map editor interface contract

The map editor's browser and desktop interface over
[`@open-northland/editor`](../editor/AGENTS.md), which owns the model, undo, checks and the fixed words.
What it needs of the app comes as arguments of `src/entry.ts`.

## View

- Tools write the model and draw only overlays. The map itself reaches the screen through
  `view/bridge.ts` alone, which keeps every stage and undo in step with the documents.
- `?editor&new=…` is untrusted input, stored only on the first save.

## An author's maps

Losing or silently changing an author's work is the worst fault here.

- Only `save/`, the library, restore and import write the map store, always against the revision they
  read. A refused save leaves the stored map intact and the open one unsaved, and a change made
  elsewhere is never overwritten unread. On desktop an edit of the folder's files counts as such a
  change.
- A first save never replaces an existing map. A loaded file replaces a stored map only after the
  author confirms and the old one is kept as an automatic version; if that fails, nothing is replaced.
  Downloads and conversions are never replaced.
- Autosave waits out a stroke, a drag, a held editor and typing, and never runs on an unsaved copy.
- Two different contents never share a revision within a session, exports included, so two copies can
  be told apart.
- Versions (`versions/`) are immutable export zips kept outside the map store; they leave only with
  their map (on desktop a removed version goes to the system trash, or to the shell's own `trash/`
  folder where the system refuses it), and pruning touches automatic ones only. The first save of a
  session that overwrites a stored map keeps the old state as one, and a failure there is reported
  without blocking the save. Restoring, and saving a map stored in an older format, need that copy
  first and refuse without it.
- On the web „Usuń” moves a map to the bin; on desktop its folder goes to the system trash after a
  confirmation, and stays in the library's bin where the system's trash refuses it.
- The editor never edits a map held as a zip: editing unpacks it first, playing does not. A map folder
  the build cannot use stays untouched and is listed with the reason.
- A saved fragment (`fragments/`) is a map zip in a store of its own, with no link to any map. One this
  build cannot read stays stored, listed and exportable.
- A new layout of a stored version or fragment record adds a step to `VERSION_RECORD_STEPS` or
  `FRAGMENT_RECORD_STEPS`.

## Owner decisions on the interface

- `Esc` unwinds one layer at a time: the focused control, a popover or armed pick, the active tool, then
  the menu.
- A refused action changes nothing and gives its reason at the control or cursor, not only in
  Sprawdzenie. Undoing a step of another stage or sub-map opens that place and says so.
- Removing something still used elsewhere asks first, in danger red with „Anuluj” as the default. Any
  other removal acts at once with „Cofnij” in the toast.
- Forms show controls, not prose: what a field means stands behind its „?”
  (`controls/explanation.ts`). Only what the author must act on stays written out.
- An action every row of a list repeats is an icon alone (`iconButton`), the removing one apart at the
  end. A panel's main action, a label that says a state and anything no glyph reads as keep their words.
- An armed tool's settings are one card (`controls/tool-card/`) in one order: whose it is, its own
  properties, how it is placed or painted, where it acts. A new control joins the group it answers.

## AI agent

- An agent's writes are ordinary steps of the map's one history. They wait while the player holds
  something open or a view is being built, and refuse if that lasts.
- The connection steps in `agent-panel/clients.ts` follow each client's current documentation; check it
  before editing them.
