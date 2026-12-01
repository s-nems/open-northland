# Generated content and the IR

The asset pipeline converts the validated Open Northland source data pack into a local `content/`
directory. The directory is ignored by Git because it contains derived game data.

The tree is laid out exactly as the app fetches it, so every host serves it as static files from `/`,
and for a production build also under the versioned `/c/<content>/` prefix
([build version](BUILDING.md#build-version)):

```text
content/
  ir.json                 validated rules and presentation bindings
  maps-index.json         one entry per decoded map: name, provenance, fingerprint, lobby seats and their
                          start relations, listing header
  bobs-index.json         the viewable atlases, for the icon gallery
  campaigns-index.json    the campaigns the data pack carries; empty when it carries none
  map-conversion-view/
    <irVersion>.json      the content rows a map import lifts a map with; the catalogue API reads it
                          at the same path under its data directory
  maps/
    <id>.terrain.json     the map's terrain document
    <id>.meta.json        the meta document: title, listing, origin and the assets the map holds
    <id>.script.json      the script document: seats, rules, computer programs and authored units
    <id>.texts.json       the texts document: one record per text id, in each language it is written in
    <id>.briefing.json    the briefing document: the mission-window pages by cutscene id
    <id>.sub-<subMap>.terrain.json, .sub-<subMap>.script.json, .sub-<subMap>.texts.json,
    <id>.sub-<subMap>.briefing.json
                          the four documents of a sub-map the map's meta lists: a sub-mission map
                          that only the map's script starts, joined into it
    <id>.asset-<asset>.png  a picture: the menu picture (the map's minimap.pcx) or a briefing page's
    <id>.asset-<asset>.ogg  a briefing recording, Ogg Opus
    <id>.map.png          optional minimap rasterized from the terrain
  bobs/                   atlases and colour LUTs: atlases.json holds every stem's manifest (the
                          sheet it cuts from, and a frame geometry the recolours of a bob set share,
                          its fields delta-coded as `decodeAtlasFrames` in packages/data reads them).
                          A sheet is stored once under the hash of its pixels. The recolours of one bob set
                          share an indexed sheet, each carrying its base64 `palette` and the sheet's
                          `imageEncoding`, `index-coverage-png`: a grey + alpha PNG with the palette
                          index in grey and coverage in alpha, which the app decodes in JavaScript.
                          Every other sheet is lossless WebP, or PNG when it has graded alpha, since a
                          browser premultiplies a decoded WebP with its own rounding; a <stem>.indexed
                          one is opaque, palette index in red, coverage in green, blue 0, except a
                          shore wave's, which holds the lift in red and the written mask in alpha
  textures/               ground pages and transition overlays
  sounds/                 the mod's sound clips, each as FLAC and Ogg Opus, alone and packed into
                          banks/ by folder; banks.json indexes both
  music/                  rendered tracks and their manifest
  gui/                    decoded interface assets
  goods/                  decoded goods art
  terrain-palettes/       the vertex colour palette map scripts index
  campaigns/<id>/         the files campaigns-index.json names: map backgrounds, title logos, route
                          overlays, silent film pictures and each language's sound track
```

`packages/data` validates the listings and sidecars the app reads; file names referenced from
`ir.json` are lower-cased like the references.

## Campaign manifest

`campaigns-index.json` (version 3, `CampaignIndex` in `packages/data`) lists the installed
campaigns. The pipeline writes it from the data pack's campaigns ([DATA-PACK.md](DATA-PACK.md#campaigns))
with the `campaigns/<id>/` tree. Each entry is one original game:

| Field | Meaning |
| --- | --- |
| `id`, `campaignId`, `order` | campaign identity, the numeric id its scripts use in `AllowMap`, and its place on the campaign screen |
| `languages` | the text languages every map of the campaign carries; the app plays the UI language, else English, else the first listed, and texts, artwork and films fall back the same way |
| `title`, `logo` | per-language title text and optional title artwork |
| `maps[]` | the campaign's maps with the numeric mission id their scripts unlock; a sub-mission map joined into the map that starts it is a sub-map of that map and is not listed |
| `background`, `stages[]` | the background picture and the stages in play order; a stage names its map id, per-language title, its point on the background and an optional `route`, the dotted path drawn into it from the previous stage, all as fractions of the background |
| `movies` | per language: an optional `intro` and numbered `videos`, of which sequence 0 is the finale; a language without films is omitted |

A film has `url`, the silent picture every language shares (`campaigns/<id>/video/<stem>.webm`),
and `audio`, this language's sound track (`campaigns/<id>/<language>/<stem>.webm`, cut to the
picture's length), plus the picture's `width` and `height`. The player plays the picture muted and keeps the track within 0.1 s of it.

## Input formats

The [source data pack](DATA-PACK.md) carries every file the stages read. Corpus counts in the documentation use an
English-locale conversion of CnMod 1.3.2; state a different input beside any claim that uses one.

| Format | Purpose | Reference |
| --- | --- | --- |
| `.ini` | readable rules and graphics bindings | this document |
| `.cif` | compiled string tables, type tables, map logic, UI strings | [`formats/CIF.md`](formats/CIF.md) |
| `map.dat` | terrain, map dictionaries, placed landscape objects | [`formats/MAPDAT.md`](formats/MAPDAT.md) |
| `.c2m` | the map editor's single-file export of one user map | `packages/formats/src/c2m.ts` and its tests |
| `.bmd` | palette-indexed sprite frames and animations | [`formats/GRAPHICS.md`](formats/GRAPHICS.md) |
| `.pcx` | palette-indexed pictures and palette carriers | [`formats/GRAPHICS.md`](formats/GRAPHICS.md) |
| `.fnt` | bitmap-font wrapper around a bob container; documented only, no stage reads it | [`formats/GRAPHICS.md`](formats/GRAPHICS.md) |
| `.cur` | Windows cursor resource | `packages/formats/src/cur.ts` and its tests |
| `.wav` | sound effects and voices | the pipeline re-encodes them as FLAC and Ogg Opus (`stages/sounds/`, `packages/formats/src/audio/`); a map's briefing voices become its Ogg Opus recordings at conversion (`packages/map-import/src/voices.ts`) |
| `.sgt` / `.dls` | DirectMusic soundtrack | `packages/formats/src/audio/sgt.ts`, `dls.ts`, performed by the pipeline's `stages/music/interpret.ts` |

The music interpreter follows the MIT [libdmusic](https://github.com/frabert/libdmusic) player, with
music-value resolution as documented by the MIT [GothicKit dmusic](https://github.com/GothicKit/dmusic)
project. Tracks publish at the 44.1 kHz synth rate, since most bank samples are 44.1 kHz.

## `ir.json`

`packages/data/src/schema/content/content-set.ts` defines the top-level `ContentSet`. Its main groups
are:

- economy: goods, jobs, job experience, buildings, weapons, armor, and vehicles;
- actors: tribes, animals, atomic animations, and body-animation bindings;
- landscape: logic types, graphics bindings, gathering joins, ground patterns, and transitions;
- buildings: bobs, construction layers, and animated overlays;
- maps and sound-bank bindings.

The document also contains a manifest:

```json
{
  "manifest": {
    "version": 3,
    "generatedFrom": { "data": "<data source name>" },
    "locale": "eng"
  },
  "goods": [],
  "jobs": [],
  "buildings": []
}
```

The remaining arrays are omitted from this example. Read the schema for the current complete list.

`parseContentSet(raw)` performs Zod validation and cross-reference checks. `IR_VERSION` records the
current schema version, and the manifest gate rejects any other stamp - older or newer - before the
rest of the document is validated. Any schema change bumps it, a new lane included. The served
`content/ir.json` goes through `parseGeneratedContentSet`, which also rejects a document missing any
lane: generated content is regenerated, never read with a lane defaulted, and the lane defaults serve
synthetic and test sets only. Both checks live on the parse seam; the app's raw graphics/atlas view of
the same document is a deliberate unchecked cast that falls back per lane.

## Where content lives in the source tree

There are three distinct layers:

1. `content/` is generated output. Never edit it by hand or commit it.
2. `packages/app/src/catalog/` contains committed fallback balance and bindings used without
   generated content.
3. `packages/app/src/game/sandbox/` assembles fallback content for scenes and development play.

When extracted data is wrong, change the pipeline or schema and regenerate. When fallback balance is
wrong, change the catalog. A scene should configure its setup, not define a private copy of the game
rules.

## Identifiers and references

Original tables use numeric ids extensively. The IR keeps those numeric join keys and adds readable
string ids where the source provides them.

Numeric ids are not always global. Before indexing by `typeId`, check the source table and the schema
to determine whether the id is scoped by tribe, record family, animation set, or another key.

Cross-reference validation catches many dangling ids, but it cannot prove that two equally numbered
rows have the intended meaning.

## Provenance

Extracted rows may include a `source` object with:

- `file`: the input path;
- `block`: the source record or section, when known;
- `layer`: base game or mod.

Not every schema carries provenance yet. The decoder is the authoritative mapping from source keys to
IR fields. Keep that mapping small, testable, and supported by source evidence from the owned files.

A map's `maps-index.json` row carries its `provenance { kind, folder }`: `kind` is `user` for a
`UserMaps` folder, `mod` for the mod's own maps (`maps/community/` and `extras/`), `catalog` for a map
installed from the catalogue, and `unknown` for anything else, a loose `Data/maps` folder included;
`folder` is the map's folder relative to its source root, never an installation path. Only `mod`,
`user` and `catalog` maps may be sent to another player, so a row without provenance counts as
`unknown`. The row also carries the `[misc_maptype]` header: `mapTypes`, the distinct
`CLEAN_MAP_TYPE_*` codes of its `maptype` lines (absent when the header declares no valid one),
`multiplayerOnly` for `mapmultiplayeronly`, and `campaign` for the `mapcampaignid` pair a sub-mission
is found by (`docs/formats/MISSIONS.md`), so a `StartSubMission` finds its map without reading every
document. Which menu lists a map from these is the menu's rule (`map-select-model.ts`). The meta
document holds the same header as the map format's `listing` (`docs/formats/MAP-FORMAT.md`).
A map other maps of its source joined as sub-maps carries `joined`: `mainFingerprint`, the
fingerprint a conversion that keeps them apart gives it, and each sub-map's `id` with the `mapId` and
`folder` it had apart, so a catalogue copy converted that way still meets it.

The map's title and description (meta document `title` and `description`, `/maps-index` `name` and
`description`) and each roster seat's `name` (the texts document's text the script names, and `/maps-index`) are `{ <lang>: text }`
records with one entry per `text/<lang>/` table that carries the string. The app reads them in the
player's language and falls back through the other shipped languages.

## Layering

Prefer readable rule `.ini` files when they exist, then readable base-game `.ini` files.
Use decoded `.cif` tables only when no readable equivalent is available. The pipeline loads base data
and applies the readable rule overrides.

Keys are case-sensitive. A repeated single-value key and a one-line list need different parsing
helpers. Test both shapes when a source table uses both.

## Map documents

A map is a persisted format of its own beside the IR: the five JSON documents, the four of each
sub-map and the assets listed under `maps/` above. [MAP-FORMAT.md](formats/MAP-FORMAT.md) specifies
them. The schemas, the lane codec, the canonical writer (`writeMapDocument`), the validator
(`validateMap`) and the lowering are `@open-northland/data/map-format` (`packages/data/src/map-format/`).
The documents are versioned by `MAP_FORMAT_VERSION`, apart from `IR_VERSION`: each names its version
in its header, and a reader refuses a newer one as made with the release its meta document names.
The content build stamp (`build-stamp.json` `mapFormat`) and the catalogue API's conversion store
carry both versions, so a change of either converts the maps again.

Each map is loaded on demand. A map's `/maps/<id>.terrain.json` is its terrain document (`TerrainDocument`,
MAP-FORMAT.md "Terrain document"), decoded with `decodeTerrain` and lowered with `lowerTerrain`, which
computes its continents, shade and roughness over the content's ground rows. A map's
`/maps/<id>.script.json` is its script document (`ScriptDocument`, MAP-FORMAT.md "Script document"),
which `lowerScript` lowers over the content to the script and authored units the world build reads.
It carries the authored units and may carry `permissions` rows from `[allowedthings]`, scoped by
player, tribe and job/house/good type. The tribe catalog's optional `permissions` lists supply the
initial allow tables; a synthetic catalog without them is unrestricted. Runtime overrides are saved
with the world.

`packages/map-import` converts an original map folder into these documents over the conversion view
(`map-conversion-view/<irVersion>.json`), for the shipped maps at each content build and for a local
or catalogue import; a converted map is converted again, never migrated
([MAP-FOLDER.md](formats/MAP-FOLDER.md)).

`packages/data/test/fixtures/map-format/v1/` holds the contract of format 1 and its corpus: small
invented maps that together use every part of the documents, as a store keeps them, none of it taken
from the game's data. `test/map-format/fixture.test.ts` checks that the corpus is written as the
format's writers write it, uses every part, lowers as it did, and that the contract states what the
code reads. Version 1 is unreleased and changes without a migration step, so a commit that changes the
documents writes the directory again with them
(`npx tsx --conditions=source packages/data/test/support/map-format/write.ts`). From release 0.9.0 on, a
released version keeps its directory and one step in `src/map-format/migrate/` lifts it to the next
version ([MAP-FORMAT.md](formats/MAP-FORMAT.md#changing-the-format)).

## Graphics and audio

Graphics decoders turn palette-indexed source frames into atlases and manifests. IR tables such as
`bobSequences`, `gfxAtomics`, `jobGraphics`, and `buildingBobs` connect logical state to those files.
Several of them are keyed by tribe as well as by type: each civilization skins the same building and
job ids with its own bob sets. The simulation does not load sprite data.

The sound bank follows the same boundary. The IR describes available groups and bindings - the
`soundfx.cif` groups, beds and jingles, the creature voice tables (`humans/sounds.cif` per tribe and
class, `animals/sounds.ini` per animal tribe) and each weapon's `soundtype_Hit` / `soundtype_NoHit` /
`soundtype_ArrowBlock` group ids - while the audio package decides what to play and owns browser playback.

## Changing the format

For a schema or pipeline change:

1. update the schema and decoder together;
2. add a synthetic decoder or loader test;
3. update consumers without adding a second interpretation of the same field;
4. run `npm run test:pipeline` against the local mod;
5. run `npm run test:content` when existing local content consumers changed;
6. bump `IR_VERSION` for a breaking shape change, or for an addition generated content must carry
   for real rather than by default.

A change to the map documents alone keeps `IR_VERSION` and follows "Map documents" above.

Generated output stays local. Commit schemas, decoder code, synthetic fixtures, and concise format
notes only.

## Save files

A save is one JSON document produced by `exportSaveGame` and `serializeSaveGame`
(`packages/sim/src/save/`). It is a distinct format: not content JSON, not the render-facing
`WorldSnapshot`, and not a replay log.

```json
{ "header": { "...": "..." }, "sections": [], "presentation": null }
```

- `header` holds `{kind, formatVersion, irVersion, contentFingerprint, missionScriptFingerprint, mapAiScriptFingerprint, mapModulesFingerprint, savedAt, mapId, subMapId, mapRulesFingerprint,
  mapFingerprint, entry, session, view, seed, tick}` and is the document's first key, so a reader
  classifies compatibility without touching sections. A later format may compress the sections but
  never the header. `subMapId` names the sub-map of the `mapId` map the run plays, null on its main
  map; like `mapId` it is opaque to the sim. `mapRulesFingerprint` is the caller's fingerprint of the
  map documents the run was built from, opaque to the sim too: a restore refuses a save that records
  one onto a target handed another or none, and a save that records none restores onto any. `entry` is a
  caller-recorded relaunch token, opaque to the sim like `mapId`: the app stores the entry URL
  search that reboots the session, so a load launched outside a running world (the main menu's save
  list) can reproduce the seat and session flags.
- `header.session` is caller-owned plain JSON or null. Export and parse copy it without interpreting
  it, and restore never applies it to gameplay. It is bounded to 4096 visited values and keys, depth
  32 and 65536 UTF-16 text units; non-JSON values, cycles and prototype keys are rejected, and null
  records that the caller had no session to describe. Lockstep owns what it writes there,
  `{version, descriptor, roster: [{player, nick}]}`: its parser validates the descriptor and the
  exact ascending seat roster, keeps modes, colors, tribes, levels, rules and the local seat, strips unknown
  fields, and allows a nick (unique, printable, trimmed, at most 24 characters) on human seats only.
  The app checks the descriptor's map and seed against the enclosing header.
- `header.view` is the saving client's view state, under the same caller-owned rules and bounds as
  `session`. The app writes `{seat, controlGroups}`: the seat that saved and each control group's
  member entity ids, keyed by group action. A load restores the groups only into the same seat.
- `presentation` is the saving client's caller-owned text or null, outside the header so a save list
  never reads it, at most 32 Mi UTF-16 units; restore never applies it to gameplay. The app writes its
  client memory there as versioned JSON, `{version, fog, names}`. `fog` is the fog memory,
  `{mapId, seat, memories, layer}`. `seat` is the saving client's local seat. `memories` holds one
  `{statics, roads}` per remembered seat, a spectator's for every watchable seat and the players'
  sight together: the remembered statics other than the static layer's placements (their draw fields
  as last seen, `statics.player` naming the seat, `-1` for the players' sight together) and the road
  nodes that seat believes laid. `layer` is the map's static layer as the drawn seat last saw it, kept
  once for every seat (placements whose quad left it, and harvestables still drawn by quad as
  `[entity, placement, state]`, the state being the node's `Resource.remaining` or a bush's stage). A
  load restores it only into a client of the same local seat on the same map, each seat's memory at
  that seat's first view; a held quad whose entity is gone or whose state moved since retires once the
  viewer sees it. `names` holds the names the player gave settlers as `[entity, pool, rawName, name]`;
  a name shows only on the entity that still carries that pool and raw name. Another layout is dropped
  whole, a malformed part alone, and the load goes on. A network game started from a save uploads it
  without its presentation, so no other seat sees a name the player gave.
- Optional `parent` stores the suspended map save, with at most 16 parent envelopes.
- `sections` is an array of string-identified sections in a fixed order: `entities` (the
  allocation counter plus the alive list), one `component` section per store in first-registration
  order with entries in per-store insertion order (both orders are behavior contracts), `rng` (the
  whole mulberry32 state), `names` (the seeded personal-name deck cursors, ordered by pool id), `fog` (present exactly when the header names a map fingerprint: the
  shared-vision groups, the masks ascending by vision group with one mask digit per cell, plus
  the rebuild-cadence fields), and `commands` (pending envelopes, the next sequence number, and `continuation`: the
  accepted input still ahead of the saved tick, as `{applyTick, envelope}` pairs with ticks past the
  save's, ascending, same-tick order preserved). A tick applies its pending endogenous and setup
  commands, then the continuation stamped for it, then fresh transport input. An export merges the
  continuation it inherited with what the caller captured, inherited first, so a save taken again
  keeps input that has not run yet. The applied log is replay history and stays out. Live transport
  input enters a save only through the session owner's capture (`withSaveContinuation` adds one to a
  save already taken, at that save's tick); a reconnection snapshot relies on the relay's frames
  instead.
- The encoding is canonical: object keys keep construction order, a `Map` component field becomes a
  single-key `{"$map": [[key, value], ...]}` wrapper holding its live insertion order (raw Map order
  is observable sim state a restore must reproduce; the `$map` key is reserved, and export rejects a
  plain record carrying it), `Fixed` values are plain integers, and export throws (naming the
  component) on any shape JSON would corrupt, such as `undefined`, a non-finite number, a class
  instance, or an object appearing twice in one export, since shared or cyclic state would restore
  as disconnected copies. The same state and export metadata serialize byte-identically, and parse plus
  re-serialize round-trips the bytes.

Beyond `view` and `presentation`, a save records simulation state only. Camera, selection and game
speed are not captured, so a loaded game reopens at the entry's default framing. Approximation: the
original also restores the camera.

Reading is split in two: `parseSaveGame` validates an untrusted document's structure (header
identity, the exact section order, allocation coherence, pending envelopes), and `restoreSimulation`
materializes it onto a fresh sim, validating value shapes as it goes plus everything that needs
loaded content or a map, and finally runs the core invariants over the rebuilt world. The IR version
and map fingerprint must match exactly. A non-null `contentFingerprint` must match the resolved content.
Required nullable `missionScriptFingerprint`, `mapAiScriptFingerprint` and `mapModulesFingerprint`
identify the resolved mission and map-AI programs and the map's modules using canonical
SHA-256 JSON fingerprints. Null means no program was
supplied; even a supplied empty program has a digest. Restore requires exact matches before
materializing state, including when a program has not initialized yet. Mission array order and all
resolved arguments participate; object key order does not. Scripts remain external content, not
embedded in a save.
The shared `packages/data/src/fingerprint/content.ts` function hashes canonical JSON with SHA-256,
preserving table and array order while excluding installation paths, provenance, goods/job display
names, locale, map inventory and sound data. It includes balance and content bindings as well as ids;
the sim memoizes it per content set. A lobby folds it with the authored goods and job names, so a
lobby match is stricter than a save's.

`contentFingerprint` and `savedAt` are nullable. `savedAt` is the caller's Unix timestamp in
milliseconds, supplied at export rather than read inside the simulation. Browser and desktop lists
prefer this timestamp over their storage write time or file mtime; saves without a timestamp retain
those fallback dates. Exports without a timestamp remain deterministic.

`SAVE_FORMAT_VERSION` is a single monotonic integer; any layout change bumps it, and `parseSaveGame`
rejects a document stamped with any other version, older or newer. There is no migration seam: the
game has no released saves to carry forward, so a layout change replaces the layout and regenerates
the committed fixture (`packages/sim/test/fixtures/save.golden`), which freezes the exact bytes of a
small populated world as the layout's tripwire; the regeneration workflow lives in
[`TESTING.md`](TESTING.md).
