# Map format: audit and proposal

Design input for the "Map format" decisions in [SPEC.md](SPEC.md). The first four sections record the
documents as they are; the schemas in `packages/data/src/schema/maps/` and
`packages/data/src/map-modules/` are the authority. The rest proposes the rebuilt format. Nothing
here is implemented.

Numbers come from the local generated content (179 converted maps, IR version 96) and two 650 x 650
class maps written by the external generator, unless a line names another source. "Probe" marks a
measurement made for this audit and not yet held by a test.

Readers: **sim** (the simulation, through the app's world build), **render**, **menu** (map list,
lobby, mission window), **nobody**.

## Current documents

A map is five JSON documents served as `/maps/<id><suffix>`, plus side files. The id is the map
folder's name slugged (`packages/map-import/src/folders.ts`); nothing inside the map names it.

### Terrain `<id>.json` (`TerrainMapFile`, strict)

| Field | Meaning | Kind | Read by | References by |
| --- | --- | --- | --- | --- |
| `width`, `height` | size in cells | authored | all | - |
| `typeIds` | per cell, the `lmlt` landscape logic type, the dominant of the cell's four half-cells | derived from placed objects | the document fingerprint; render and minimap only when `ground` is absent. Collision and the sim, which builds its own grid, ignore it | IR landscape `typeId` |
| `ground.patterns`, `.a`, `.b` | per cell, the pattern of the top (A) and bottom (B) triangle | authored, baked by the original editor from a material brush | render, collision (pattern, `logicType`, `trianglepatterntypes` row), minimap | per-map name dictionary; lanes index it by position |
| `transitions.types`, `.a1 .b1 .a2 .b2` | up to two overlay layers per triangle | derived, baked by the original editor | render | per-map dictionary; a value `v` packs record `floor(v / 6)` and pair `v % 6`, 255 none |
| `objects.types`, `.placements` | landscape objects (trees, stones, crops, shore waves, walls) on half-cell nodes | authored | sim, render | per-map dictionary of `[GfxLandscape]` `EditName`s; flat `[hx, hy, typeIndex]` triples |
| `objects.levels` | per placement: growth level, or a chest's contents type, or a goods pile's unit count, or 100 on walls | authored | sim, render | number whose meaning depends on the object's type |
| `objects.owners` | per placement: player slot or `null` | authored (walls and gates only) | sim, render | player slot |
| `elevation` | height per cell, 0..250 | authored | render, sim (palisade slope test) | - |
| `brightness` | baked shade per cell, 127 neutral, the border fades to 0 | derived, rule unknown | render | - |
| `shore` | `lmms` sampled at each cell centre | derived | nobody | - |
| `tints` | vertex colour per cell | authored | sim (tint state, `SetVertexColor`), render | index into the content's `vertexcolors` palette |
| `continents` | `lmco` label per half-cell node | derived | sim: fish matching, `HumanIsOnContinent`, `BuildHouseOnContinent` | label that each `fishSwarms[].continent` repeats |
| `roughness` | `lmpr` walk-cost class per node, 0..5 | derived | sim (step time, shoe and food wear) | - |
| `fishSwarms[]` | `hx`, `hy`, `count` 1..30, `continent` | authored; `continent` derived | sim | continent label |
| `entities.buildings[]` | `name` (`[GfxHouse]` `EditName`), `level`, `player`, node, `missionId`, `goods[]` | authored | sim | name; slot; mission object id; goods by name, rarely a digit string |
| `entities.humans[]` | `tribe`, `role` (`[jobtype]` name), `player`, node, `missionId`, `behaviourFlags`, `producedGood`, `attach[]`, `boardVehicleAt`, `experience[]` | authored | sim | names in the original's spelling; `attach` and `boardVehicleAt` name another placement by its node; `experience.track` numeric |
| `entities.animals[]` | `species`, `player` (20 wild), node, `missionId`, `behaviour` bits | authored | sim | species name; mission object id |
| `entities.vehicles[]` | `tribe`, `type`, `player`, node, `missionId`, `goods[]` | authored | sim | names; mission object id |
| `entities.guides[]` | signposts: `player`, node | authored | sim | slot |
| `entities.familyLinks[]` | `marry` and `childOfWoman` pairs | authored | sim | each person by the node it was placed on |

### Script `<id>.script.json` (`MapScript`, strict)

| Field | Meaning | Kind | Read by | References by |
| --- | --- | --- | --- | --- |
| `players[]` | `player`, `type` (`none`, `human`, `ai`), `tribeId`, `colorId`, `name` | authored; `name` is copied from the string table in every language | sim, lobby, menu | slot; tribe code 1..7; colour code 0..9; copied text |
| `diplomacy[]` | directed `from`, `to`, `state` | authored | sim, lobby | slots |
| `relationFlags[]` | `notChangeable`, `hide`, `hideDetails` pairs | authored | sim, diplomacy window | slots |
| `multiplayer` | `slotOptions` (`playeroption`), `hiddenSlots`, `fixedColors`, raw `other` | authored | lobby, menu | slots |
| `multiplayerGoals[]` | goods, inhabitants, won or lost by mission | authored | sim (match) | good codes |
| `specialItems[]` | starting papers: `player`, `kind` 1..7, `param` | authored | sim | kind code; house type code |
| `permissions[]` | `[allowedthings]` rows | authored | sim | numeric `tribe` and a `typeId` scoped by `kind` |
| `ai[]` | per seat: switches, unit limits, rest position, typed `conditions[]` and `tasks[]` | authored | sim | condition slots 0..99, 100000 always, 100001 never; numeric tribe, job, house type, stance, diplomacy state; player 20 = any; ticks |
| `misc[]` | raw `playerdata` and `playermisc` lines: `nametribe` (849 lines), `nametribeshort` (848), `noseenfirstmessage` (476), `playerneverdies` (349), `playerhideinmenu` (16) | authored | sim reads `playerneverdies`; the importer copies `nametribe` into `players[].name`; the rest nobody | raw tokens holding slots and string ids |
| `humanNames[]` | `humanId` to `stringId` | authored | sim | mission object id; string id |
| `humanPalettes[]` | `humanId` to a recipe | authored | sim (laid on each placed settler), render | mission object id; `randompalette.ini` recipe name |
| `tradeAgreements[]` | per house group: given and taken good and amount | authored | sim | object id; good codes |
| `weather[]` | rectangles with a density | authored | sim, render | nodes |
| `missions[]` | `debugName`, `descriptionStringId`, `description`, `active`, `visible`, `successfullIf` 0..3, `goals[]`, `results[]`, `other[]` | authored; `description` copied in one language | sim (decoded at world build), mission window | a mission is addressed by its position in the array; goal and result lines are raw `{key, values}` tokens holding slots, object ids, string ids, cutscene ids, and names or numeric ids |
| `modules` | siege, gear schedule, heroes, death drops, demobilized start, each with its own `version` | authored (`opennorthland.json`) | sim | slots, content slugs, map string ids, nodes |
| `source` | provenance of the decode | nobody (the fingerprint strips it) | - |

### Meta, strings, briefing

| Document, field | Meaning | Kind | Read by | References by |
| --- | --- | --- | --- | --- |
| meta `provenance` | `kind` (`mod`, `user`, `catalog`, `unknown`) and source `folder` | written by the converter | menu; the delivery rule (only `mod`, `user`, `catalog` travel) | folder path |
| meta `campaign` | `mapcampaignid` pair | authored | sub-mission lookup, campaigns | numeric pair |
| meta `name`, `description` | per language | authored, copied from the string table | menu, lobby | - |
| meta `musicType` | `DM_MUSIC_TYPE_*` 0..38 | authored | audio | numeric code |
| meta `mapTypes`, `multiplayerOnly` | `CLEAN_MAP_TYPE_*` codes | authored | menu | numeric codes |
| meta `mode` | `of`, `name`, `detail` | authored (`opennorthland.json`) | menu | `of` is another map's folder-derived id |
| meta `roomDefaults.oreYield` | 2, 3 or 5 | authored | lobby | - |
| `<id>.strings.json` | `{ <lang>: { <stringId>: text } }` | authored | mission window, notices, info lines, names | numeric string ids, one table per language |
| `<id>.briefing.json` | `texts: { <lang>: { <cutsceneId>: HypertextBlock[] } }`, rendered from `.hlt` pages | authored | mission window | page by `PlayCutscene` number; picture by content-hash file name; voice by the callback `[2000, clip, 0]` |

`MapMeta` is the one non-strict schema. `docs/DATA-FORMAT.md` still describes a `base` provenance
kind and a `layer` field the schema no longer has.

### Side files and listings

| File | Meaning | Kind | Read by |
| --- | --- | --- | --- |
| `<id>.png` | menu picture (`minimap.pcx`) | authored | menu |
| `<id>.map.png` | minimap raster (`packages/map-import/src/minimap.ts`) | derived | menu |
| `<id>.voice-<lang>-NNNN.wav` | a briefing line, per language and clip number | authored | mission window |
| `<id>.pictures-<hash>.png` | briefing picture of an installed map; shipped maps read `/gui/hypertext/<hash>.png` | authored | mission window |

`maps-index.json` rows and installed-map records are derived from meta and script
(`packages/map-import/src/index-entry.ts`): seat eligibility, start relations, flags, fingerprint.

`opennorthland.json` is not a sixth document. The converter applies its `objects` edits to the
terrain, moves `modules` into `script.modules` (notices keep their string ids), and resolves `mode`
(texts copied) and `roomDefaults` into meta.

## Authored and derived

### Derived lanes the editor must recompute

| Lane | Computed from | Local after a stroke | TypeScript | External generator | Known fidelity |
| --- | --- | --- | --- | --- | --- |
| `transitions` | the materials at each triangle's three corners | yes, the triangles whose corners changed | none; the renderer only reads the lane | own rule: material priority order, pair chosen from the overlay's alpha at the corners, variant 1 or 2 by position, two layers at most; its notes say it is not the original's rule | unknown, never compared with the corpus |
| `ground` variant | material and position | yes | none | own rule: 3 x 4 tile blocks, random block variant | unknown. The material is authored; only the variant inside it is derived |
| `brightness` | elevation slope and a border fade, possibly hand shading | yes, if the rule is local | none faithful. `packages/render/src/data/terrain/hillshade.ts` is our own shading, used in full only when the lane is absent | own rule: gradient, noise, rim fade | unknown. Probe: a least-squares fit of each cell to its 3 x 3 elevation neighbourhood explains R² 0.22 to 0.71 on three maps and hits the exact value on at most 2.4% of cells; flat cells carry many different values. Either the rule is not linear in height or the lane holds authored shade |
| `roughness` | the touching triangles' `moveresistance` (`trianglepatterntypes`), roads | yes, the nodes the changed triangles touch | none (the Knowledge window reads `moveresistance` per ground) | not written; the sim then reads 2 on land and 1 on water | Probe: the floor of the mean `moveresistance` over the walkable triangles touching a node (else the lowest value of the other touching triangles, 0 on the frame) reproduces 98.4% of 29.5 million nodes over 179 maps, 8 maps exactly. 98% of the residue is nodes without a walkable triangle that read 0; most of the rest read 1 where the rule gives 2 to 4, consistent with roads (`lmro` nodes hold 1). Close, not settled |
| `continents` | node kinds joined without the edge rule or the frame ([MAPDAT.md](../../formats/MAPDAT.md)) | no: a stroke can join or split bodies anywhere, so the whole map is relabelled (one linear flood fill) | none for `lmco`; the sim labels its own components from the walk graph; the continent goals fall back to them when the lane is absent | water bodies of its material grid plus a 3-cell fringe; land 0 | the original's lane is stale on several maps (MAPDAT.md) |
| `fishSwarms[].continent` | the label at the swarm's node | yes | none | from its water labels | follows `continents` |
| `typeIds` | each object's `LogicType` stamped on half-cells, then the per-cell dominant | yes | the reduction only (`packages/formats/src/mapdat/terrain.ts`, itself a named approximation); the stamp is not implemented | writes 1 everywhere | not needed: no real consumer |
| `shore` | `lmms`, distance to blocked nodes capped at 7 (unverified meaning) | yes | none | not written | not needed: no consumer |
| shore waves | `misc_waves` landscape objects along coasts | yes | none | scatters waves on 12% of water cells, own rule | unknown whether the original editor places them itself; on the largest map 126,602 of 395,193 placements are waves |

### Derived at load already, not stored

- Walk graph (`lmtw`): `groundLattice` in `packages/data` from the ground triangles alone, byte-identical
  on all 130 owned decodable maps. Exact and local.
- Object blocking (`lmwb`, `lmbb`): stamped from `LogicWalkBlockArea` and `LogicBuildBlockArea`;
  `lmwb` is byte-identical on 129 of 130 maps, `lmbb` on most. Building and sowing use a cell rule
  that is a named approximation.
- Minimap raster and lobby rows: TypeScript, from the documents.

### Authored but lost on import today

- `emmi`, the road overlay per node, is not imported, so painted roads on original maps disappear.
- AI lines the reader does not know (`AI_MainTask_BuildHouse`, the indexed house build and upgrade
  switches) and AI rows the schema refuses are dropped without a trace, unlike mission lines.
- `[StaticObjects]` verbs outside the known set are skipped, as the original's loader skips them.

### Where the new engine work is

1. A ground material model and a transition rule. No TypeScript exists and no rule is verified
   against the corpus. It decides whether painting next to an imported area looks like the original.
2. Brightness: no rule is known; a stored lane plus a local approximation is the fallback.
3. Shore waves, if the editor places them.
4. Roughness: a close rule exists from the probe; the residue needs settling, roads included.
5. Continents relabel: simple, but it changes rule outcomes if it replaces the original's lane.

Walk edges and walk blocking, what navigation needs, are already exact in TypeScript.

## Fragile references

| Reference | Where | Why it breaks | Stable form |
| --- | --- | --- | --- |
| Missions by position | `ActivateMission`, `DeactivateMission`, `CheckMission`, `IsMissionDone`, `IfMissionIsActive`, `SetVisible`; saved mission state keyed by index | inserting or moving a rule renumbers every later one | `rules[].id`; references hold the id; array order stays the evaluation order; the world build computes indexes |
| String ids | mission `description`, `CreateTribute`, `InfoShowString`, `InfoCount*`, `SetHumanName`, `humanNames`, `nametribe`, module notices, hero names, `mode` | a number in a per-language table; the script also holds copies (`players[].name`, `missions[].description`) | text id into one table; no copies |
| Cutscene ids | `PlayCutscene` to a briefing page | one number across every language's page set | page id |
| Voice clips | callback `[2000, clip, 0]` to `NNNN.wav` per language | a number joined to a file name | voice block naming an asset per language |
| Player slots | everywhere | none: a slot is the sim's player index, not a file position | keep slot numbers as the seat identity; named constants for 20 (`wild` on animals, `any` on AI conditions) |
| Mission object ids | `missionId` on placements, `humanId`, `vehicleId`, `objectId` parameters, `humanNames`, `humanPalettes`, `tradeAgreements` | one number names a group, houses and animals share one kind, 0 means every untagged object, and results assign ids at runtime | `groups[]`: `{ id, kind: 'human' \| 'vehicle' \| 'object', number, label }`; placements and rule fields name the group; `number` stays explicit so imported values and runtime `ChangeMissionId*` targets still match; 0 is the constant `untagged` |
| Placement links | `familyLinks` by node; `attach` by house node; `boardVehicleAt` by vehicle node | moving an object breaks the link; two objects on one node are ambiguous | every placement gets an `id`; links name ids |
| AI condition slots | `slot`, task `condition`, `onConditions.slots`, `source` | numbers 0..99 plus two magic values | condition `id`; references hold an id or `always` or `never` |
| Tribute slots, info line indexes, external flags | goals and results | small per-map number spaces with no declaration | declared entries (`tributes[]`) with ids; info lines and flags stay numbers, typed |
| Content codes | `tribeId`, `colorId`, `permissions`, `specialItems.param`, goods in trades and match goals, AI tribe, job, house type, stance, state, `musicType`, `mapTypes`, `experience.track`, chest contents in `levels` | `logicdefines.inc` codes and IR typeIds; typeIds are scoped (one building typeId spans five tribes) | content slugs (`viking`, `water`, `headquarters`, `handcart`) and named enums for colours, stances, states, map kinds, music |
| Names in the original's spelling | placement `tribe`, `role`, `name`, goods; name parameters, some written as numbers (`EnableHouse 0 "viking" 41`) | case and spelling variants (`Child_Male`, `herb & mush guy`, good `49`) are joined again at every load | the importer writes the canonical slug once; an unresolvable name stays raw with a warning |
| `typeIds` lane | terrain | IR typeIds of one content build | dropped |
| Per-map dictionaries | `ground.patterns`, `transitions.types`, `objects.types` | positional, but local to one document and rewritten with its lanes | kept as compression; nothing outside the document points into them |
| `levels` | terrain | growth, chest contents, pile count and wall marker in one lane | `level` for growth and walls; a sparse `contents` field for chests and piles |
| Map identity from the folder | id, `mode.of`, file names, `header.mapId` in saves | renaming a folder makes another map; a copy under two ids is two maps | `identity.id` inside the map |
| Sub-mission by campaign pair | `StartSubMission` resolved over `meta.campaign` in a pool of maps | a global numeric pair; refused when not unique | sub-maps listed in the parent; `StartSubMission` names a sub-map id |
| Document fingerprint | `mapDocumentsFingerprint`: terrain and script, provenance stripped | words stay out but the copied texts in the script count; a cosmetic lane counts | see "Fingerprint" below |
| Save map fingerprint | the sim's `mapFingerprint`: grid, objects, ground kinds and edges, continents, fish, tints | `elevation` and `roughness`, which the sim reads, are not covered, so a save loads on a map whose heights were edited | saves also record the map's rules fingerprint |

## Proposed format

### Principles

- One format, five documents, JSON. The game loads what the editor saves.
- Every document opens with the same header; the identity lives in meta.
- The sim does not change. The world build turns ids and names into the numeric program the sim runs
  today (`resolveMissionScript`, `contentJoins`), so determinism and saves keep their seams.
- A derived lane is stored ("baked") when we cannot recompute it exactly, so an imported map looks
  and plays as before; the editor recomputes it around each change. A lane we can recompute
  exactly, or that nobody reads, is not stored.
- A reference is an id or a name. A position in a file is never a reference.

### Header and identity

```ts
interface DocumentHeader {
  readonly kind: 'terrain' | 'script' | 'meta' | 'strings' | 'briefing';
  readonly format: number;     // MAP_FORMAT_VERSION, the same in all five documents
  readonly map: MapId;         // meta.identity.id; a document of another map is refused
  readonly subMap?: SubMapId;  // on a sub-map's documents
}

interface MetaDocument {
  readonly header: DocumentHeader;
  readonly identity: {
    readonly id: MapId;          // lower-case UUID for editor maps, the folder slug for converted originals
    readonly revision: number;   // +1 on every save
    readonly title: MapText;
    readonly description?: MapText;
    readonly author?: { readonly name: string };
    readonly created: { readonly release: string; readonly at: string };  // game release, ISO time
    readonly saved: { readonly release: string; readonly at: string };
    readonly content: { readonly pack: string };  // the data pack the names were checked against
    readonly origin?: {
      readonly kind: 'original' | 'editor' | 'generator';
      readonly folder?: string;  // relative source folder of a converted original
      readonly guid?: string;    // the original's `mapguid`, when the map carries one
      readonly copyOf?: MapId;   // "save under a new identity"
    };
  };
  readonly listing: {
    readonly kinds: readonly MapKind[];  // named CLEAN_MAP_TYPE_* values
    readonly multiplayerOnly?: true;
    readonly music?: MusicName;
    readonly mode?: { readonly of: MapId; readonly name: TextId; readonly detail?: TextId };
    readonly roomDefaults?: { readonly oreYield?: 2 | 3 | 5 };
    readonly campaign?: { readonly campaign: number; readonly mission: number };  // converted campaign maps only
  };
  readonly subMaps: readonly { readonly id: SubMapId; readonly title: MapText }[];
  readonly picture?: AssetId;
  readonly assets: readonly { readonly id: AssetId; readonly type: MediaType; readonly bytes: number }[];
}
```

The delivery classification (shipped, mod, catalogue, own) moves to the library record: it describes
a copy, not the map.

### Terrain

```ts
interface TerrainDocument {
  readonly header: DocumentHeader;
  readonly width: number;
  readonly height: number;
  readonly materials: { readonly names: readonly string[]; readonly lane: Lane };  // per cell, the material at its vertex: what the brush paints
  readonly ground: { readonly patterns: readonly string[]; readonly a: Lane; readonly b: Lane };  // baked
  readonly transitions: { readonly types: readonly string[]; readonly a1: Lane; readonly b1: Lane; readonly a2: Lane; readonly b2: Lane };  // baked
  readonly elevation: Lane;
  readonly brightness: Lane;   // baked
  readonly roughness: Lane;    // baked, per node
  readonly tints?: Lane;
  readonly landscape: {
    readonly types: readonly string[];  // [GfxLandscape] EditNames
    readonly nodes: Lane;               // the placed nodes, row-major, as node indexes
    readonly type: Lane; readonly level: Lane;
    readonly owner?: Sparse<Slot>; readonly contents?: Sparse<number>;
  };
  readonly fish: readonly { readonly hx: number; readonly hy: number; readonly count: number }[];
  readonly roads?: Lane;       // emmi, once the importer keeps it
}
type Lane = { readonly encoding: 'u8' | 'u16' | 'u32'; readonly data: string };  // or a number array, see open questions
```

Dropped: `typeIds`, `shore`, fish `continent`, and `continents` if the owner accepts labelling at load.
A landscape object is identified by its node: a node holds one object, as `emla` allows, and rules
already name landscape by point (`SetLandscape`, `RemoveLandscape`).

### Script

```ts
interface ScriptDocument {
  readonly header: DocumentHeader;
  readonly seats: readonly Seat[];
  readonly relations: readonly { readonly from: Slot; readonly to: Slot; readonly stance: Stance; readonly lock?: 'fixed' | 'hidden' | 'hiddenDetails' }[];
  readonly lobby: { readonly fixedColours: boolean; readonly goals?: readonly MatchGoal[] };
  readonly groups: readonly Group[];
  readonly units: readonly Unit[];      // the placements, moved from terrain.entities
  readonly tributes: readonly { readonly id: TributeId; readonly slot: number }[];
  readonly rules: readonly Rule[];      // array order is evaluation order
  readonly computer: readonly ComputerSeat[];
  readonly start: { readonly papers: readonly Paper[]; readonly permissions: readonly Permission[]; readonly trades: readonly Trade[]; readonly weather: readonly WeatherArea[] };
  readonly modules: MapModules;         // no per-module version: the format version covers them
  readonly raw: readonly { readonly section: string; readonly tokens: readonly string[] }[];
}
interface Seat {
  readonly slot: Slot; readonly tribe: TribeName; readonly colour: ColourName;
  readonly control: 'human' | 'computer' | 'closed';
  readonly lobby?: readonly ('human' | 'computer' | 'closed')[];  // playeroption
  readonly name?: TextId; readonly shortName?: TextId;
  readonly hidden?: true; readonly neverDies?: true; readonly noFirstSeenMessage?: true;
}
type Unit = { readonly id: UnitId; readonly seat: Slot | 'wild'; readonly hx: number; readonly hy: number; readonly group?: GroupId } & (
  | { readonly kind: 'settler'; readonly tribe: TribeName; readonly job: JobName; readonly behaviour?: Behaviour; readonly name?: TextId; readonly palettes?: readonly string[]; readonly gathers?: GoodName; readonly worksAt?: readonly UnitId[]; readonly crews?: { readonly vehicle: UnitId; readonly inside: boolean }; readonly spouse?: UnitId; readonly mother?: UnitId; readonly experience?: readonly { readonly track: string; readonly amount: number }[] }
  | { readonly kind: 'building'; readonly house: string; readonly level: number; readonly stock?: readonly Stock[] }
  | { readonly kind: 'animal'; readonly species: TribeName; readonly behaviour?: number }
  | { readonly kind: 'vehicle'; readonly tribe: TribeName; readonly vehicle: VehicleName; readonly stock?: readonly Stock[] }
  | { readonly kind: 'signpost' });
interface Rule {
  readonly id: RuleId; readonly label?: string;
  readonly active: boolean; readonly visible: boolean; readonly goalText?: TextId;
  readonly require: 'all' | 'any' | 'half' | 'none';
  readonly when: readonly Goal[]; readonly then: readonly Result[];
}
```

Units move to the script because every reference to a placement (seat, group, family, workplace,
crew, name, palette, trade) is a script concept, and the terrain document is then only grids.

### Typed goals and results

The opcode table in `packages/data/src/missions/opcodes.ts` (63 goals, 103 results, built from 35
parameter kinds in `params.ts`) already drives a typed decode, `decodeMissionGoal` and
`decodeMissionResult`, into the unions `MissionGoal` and `MissionResult`. The app runs it at every
world build and then joins names to typeIds (`packages/app/src/game/world/mission-script.ts`); the
sim receives `MissionScript` and evaluates 62 goals and 102 results (missing:
`IsLandscapePlayer10ConstructionSignOnPoint`, `CloseMap`). Unknown names decode to index 0 (`True`,
`None`) and missing tokens to zero, both named approximations.

The format stores the decoded union, `{ op, ...fields }`, with `op` the table's own name, and the same
table generates the format schema, so decoding and format cannot drift. Each parameter kind maps to a
stored form:

| Parameter kind | Stored as |
| --- | --- |
| `player`, `otherPlayer` | slot |
| `tribeName`, `jobName`, `vehicleTypeName`, `goodName`, `houseTypeName` | content slug |
| `houseName` (with `level`), `landscapeName` | the `[GfxHouse]` or `[GfxLandscape]` `EditName` |
| `humanId`, `otherHumanId`, `vehicleId`, `otherVehicleId`, `objectId` | group id |
| `missionIndex` | rule id |
| `stringId` | text id |
| `cutsceneId` | page id |
| `tributeSlot` | tribute id |
| `campaignId` + `mapId` | `StartSubMission`: sub-map id; `AllowMap`, `CloseMap`: the pair |
| `point` | `{ hx, hy }` |
| `diplomacyName` | `friend`, `neutral`, `enemy` |
| `behaviourFlags` | named bits (MISSIONS.md "Human behaviour flags") plus `otherBits` |
| `soundId`, `externalFlag`, `index`, `extra`, `amount`, `range`, `level`, `seconds`, flags | number or boolean as today |

A line whose opcode the table does not know, or whose token count differs from its row, is stored
in place as `{ op: 'raw', tokens }`. The game decodes it as it does now; the editor shows it as raw
text with a warning. In the corpus 34 of 44,418 goal and result lines, in 10 maps, have an unknown name.

Computer seats keep today's typed `MapAiCondition` and `MapAiTask` with four changes: a condition has
an `id` instead of a slot and references hold ids or `always` or `never`; tribe, job and house type
are slugs (house type 0 is `any`), stance and state are names, `player` 20 is `any`; times are seconds (the
stored ticks are minutes x 720 or seconds x 12, so the conversion is exact); unknown AI lines go to
`raw` instead of being dropped.

### Strings and briefing

```ts
interface StringsDocument {
  readonly header: DocumentHeader;
  readonly languages: readonly Language[];
  readonly texts: Readonly<Record<TextId, Partial<Record<Language, string>>>>;  // one record per text
}
interface BriefingDocument {
  readonly header: DocumentHeader;
  readonly pages: readonly {
    readonly id: PageId; readonly label?: string;
    readonly blocks?: readonly Block[];  // a page made in the editor: texts by id, pictures and voices by asset
    readonly byLanguage?: Partial<Record<Language, readonly HypertextBlock[]>>;  // a converted page, verbatim
  }[];
}
```

One record per text lets the editor list missing translations from one place. Converted pages keep
their per-language blocks, since the original lays out each language's page separately.

### Sub-maps, assets, editor state

- A sub-map has its own five documents under the parent's identity (header `subMap`), stored and
  exported with the parent. `StartSubMission` names a sub-map id and never searches other maps. A
  save records `mapId` and `subMap`. Network play refuses world transitions today, so a room sends
  only the map it starts.
- Pictures and audio are files beside the documents, named by content hash
  (`<mapId>.asset-<sha256 prefix>.<ext>`) and listed in `meta.assets`. A reference is the asset id;
  equal bytes are one file; the game checks the hash on load and on transfer. The minimap stays
  derived and unstored.
- No editor-only state is needed for the first version: SPEC.md keeps a hand-picked transition or
  shade until the author paints next to it, which baked lanes already give. If a pick must survive
  later painting, it belongs in a sparse `pins` list in the terrain document that only the editor reads.

### Fingerprint

- The rules fingerprint replaces `mapDocumentsFingerprint`: SHA-256 of the canonical terrain and
  script documents without their headers, so a copy under a new identity matches its original. It
  covers everything the sim reads, and the baked render lanes that share the terrain document.
- Strings, briefing, meta and assets stay out, as now. With the copied texts gone from the script,
  no text enters it.
- A save records the rules fingerprint beside the sim's own, closing the elevation and roughness gap.
- Assets are checked by their own hash.

## Import of original maps

The converters (`packages/map-import` for local and catalogue imports, the pipeline for shipped maps)
write the current format directly. They never go through the migration chain.

1. Lanes are copied as today. `typeIds` and `shore` are dropped; `materials` is inferred per vertex
   from the touching patterns' `editGroups`; the `opennorthland.json` object edits are applied.
2. Missions become rules with ids from their position (`r12`) and `debugName` as label; every mission
   reference becomes a rule id.
3. Mission object ids become groups per kind, keeping their numbers.
4. Placements get ids; family, workplace and crew links are resolved from nodes to ids. A node that
   names two candidates is a warning and the link stays raw.
5. String ids become text ids (`s30`); copied texts are dropped; the per-language tables are inverted.
6. Cutscene ids become page ids, voice callbacks and pictures become assets.
7. AI slots become condition ids; codes become names.
8. Names are written as canonical slugs through the same joins the world build uses; one that does
   not resolve stays raw with a warning.
9. `misc` lines become seat fields (`nametribe`, `nametribeshort`, `playerneverdies`,
   `noseenfirstmessage`, `playerhideinmenu`); the rest go to `raw`.
10. Identity: the folder slug as today, `origin.folder` and `origin.guid` recorded.
11. Sub-maps: maps that a `StartSubMission` pair resolves to inside the same source tree join the
    starting map's package when each pair names exactly one map; otherwise they stay separate maps
    and the pair is kept.

Proof that import is faithful: over the local corpus (`npm run test:content`), the resolved mission
program, the sim's map fingerprint and the rendered lanes are equal before and after the change.

## Migration

- `MAP_FORMAT_VERSION` lives with the format schemas in `packages/data/src/map-format/`, separate
  from `IR_VERSION`. `packages/data/AGENTS.md` ("any schema change bumps `IR_VERSION`") gets an
  exception for it.
- Until the first release with the editor there is version 1 and it is replaced freely.
- A release that changed the format freezes its version and adds one step from the previous released
  version, `packages/data/src/map-format/migrate/v<N>.ts`: a pure function over plain JSON. A step
  that renames content carries its own rename table and never reads `ir.json`.
- Each released version keeps a fixture, `packages/data/test/fixtures/map-format/v<N>/`: one small
  map with every document, every rule shape, a sub-map and an asset. The test migrates each fixture to
  the current version and compares it with the current fixture.
- Reading runs every step from the stored version. The library writes the migrated documents back
  on the author's next save; the fingerprint is taken over the migrated form, so two players of one
  release agree whichever version each stored.
- A newer version is listed as "made with release X", and cannot be played, sent or edited.
- An older version, however old, is migrated; no floor exists until the owner sets one.
- Shipped and catalogue originals are converted again from their sources at each content build, not
  migrated; the installed-map record's IR-version staleness stays for them. Editor maps have no
  source and are migrated instead of rebuilt.
- The catalogue stores uploaded editor maps at their version and serves them migrated per release.

Draft replacement for the root `AGENTS.md` "Persisted state":

> The game is unreleased: no save or fixture exists outside this repository and its developers'
> machines. Persisted formats are replaced, never migrated, with one exception below.
>
> - A layout change bumps the format's version and regenerates its committed fixture in the same
>   commit. A reader accepts exactly its own version and rejects every other one. Do not write
>   version-lifting steps, keep historical fixtures, or tolerate a field an older build wrote or
>   omitted. A save of another release is refused with a message naming that release.
> - Map documents are the exception from the first release that ships the editor. A release that
>   changes them freezes `MAP_FORMAT_VERSION` and adds one migration step from the previous released
>   version with that version's fixture (`packages/data/src/map-format/`). A reader migrates every
>   older released version and refuses a newer one. Between releases the unreleased version changes
>   without a step. Converted original maps are regenerated, not migrated.
> - Do not keep a code path only so an old golden, state hash, component shape, or hand-made test
>   fixture survives. Fix the fixture and move the golden in the same commit, naming the behavior change.
> - Generated content is gated, not migrated; `packages/data/AGENTS.md` owns that gate.

## Size

| Document | Largest | Bytes | gzip -6 |
| --- | --- | --- | --- |
| terrain, converted | `wielka_kolonizacja_iii_1_0`, 450 x 550, 395,193 placements | 21.3 MB | 2.4 MB |
| terrain, external generator | 650 x 650 | 25.3 MB | 3.4 MB |
| terrain, external generator | 688 x 688 | 29.5 MB | 4.1 MB |
| script | `walhalla`, 526 missions | 469 KB | 29 KB |
| briefing | `boso_przez_swiat` | 1.0 MB | 291 KB |
| strings, meta | | 29 KB, 3 KB | |
| voices | 414 WAV files, 396 MB together | 5.8 MB | |
| pictures, minimap rasters | | 54 KB, 757 KB | |

- What dominates a large terrain document: `objects.placements` (22% on the converted map, 27% on the
  650 x 650 one), `continents` (15%, 13%), the four transition lanes together (18%, 26%), the two ground
  lanes (9%, 13%), `roughness` and `owners` (9% each on the converted map; `owners` is all `null` there).
- Compression today: the web image precompresses every `.json` with gzip -9 and nginx serves it
  (`gzip_static on`) and gzips JSON on the fly. The desktop protocol serves files from disk as stored.
  Installed and imported maps are stored uncompressed (IndexedDB on the web, within a 512 MiB budget;
  files on the desktop). A room transfer gzips the five documents into one envelope: at most 32 MiB
  compressed and 64 MiB of JSON. Voices and pictures do not travel.
- Encoding probe on the 650 x 650 map: dropping `typeIds`, `shore` and `continents` takes it from 25.3
  to 21.1 MB (gzip 3.38 MB); base64 lanes take it to 11.5 MB (gzip 2.57 MB). A stored per-node
  `roughness` adds about 2.3 MB as base64.
- Parse probe, Node 26 on a desktop machine, 21 to 25 MB documents: `JSON.parse` 49 to 58 ms,
  `JSON.stringify` 24 to 31 ms, gzip level 1 57 to 76 ms, the zod check `parseTerrainMap` 320 to 377
  ms. Checking arrays element by element costs more than parsing.

To measure before the format is fixed, on the target small laptop in a browser: an autosave of a
650 x 650 map (serialize, store in IndexedDB, on the main thread or in a worker); saving only the
documents that changed; whether base64 lanes cut the validation cost to one string check and one
typed-array decode; the load of a 650 x 650 map from the library to the first frame.

## Open questions for the owner

1. **Lane encoding.** (a) Number arrays, readable and diffable in a text editor; (b) base64 packed
   bytes inside the JSON, about half the size and cheaper to check. Recommendation: (b) for lanes the
   size of the grid, numbers everywhere else.
2. **Continents.** (a) Keep the original's lane, baked, and relabel by its rule after an edit; (b) drop
   it and label from the walk graph at load, accepting changed fish matching and continent goals on
   the original maps whose lane is stale. Recommendation: (b), measured first over the corpus as the
   number of maps whose rule outcomes or fish change.
3. **Materials lane.** (a) Store a per-vertex material, inferred on import, as the brush's source of
   truth; (b) store only the final patterns and infer materials around each stroke. Recommendation:
   (a); the transition rule needs it and it costs one byte per cell.
4. **Identity of converted originals.** (a) Keep the folder slug; editing a shipped map always saves a
   copy with a new id; (b) give every map a new id on first import. Recommendation: (a), since saves
   and campaign stages name shipped maps by slug.
5. **Content drift.** A map names a building, good or object the current data pack lacks. (a) The
   game refuses the map and the editor lists the names; (b) the game loads it without them.
   Recommendation: (a), with migration steps carrying renames the pack makes.
6. **How far back migration reaches.** (a) Every released version forever; (b) a floor of N releases.
   Recommendation: (a) while steps stay small; revisit when the chain costs time.
7. **Assets.** Audio format and size caps, and whether a room sends pictures and voices within the 32
   MiB budget. Recommendation: Ogg Opus for voices, converted on upload, PNG for pictures, assets sent
   with the map, caps set after a measurement (SPEC.md lists the limits as open).
8. **Fingerprint scope.** (a) Terrain and script, words excluded (as now); (b) everything. With (a) a
   player holding the same rules reads their own copy's words. Recommendation: (a).
9. **Briefing pages made in the editor.** (a) One layout with translated texts; (b) a layout per
   language as the original does. Recommendation: (a) for new pages, converted pages kept as they are.
10. **Imported sub-maps.** (a) Join a map and the sub-maps its pairs resolve to into one package on
    import; (b) keep them separate maps linked by pair. Recommendation: (a) when every pair resolves
    to one map in the same source, else (b).

## Unknowns to verify

- The original editor's transition rule: which material draws over which, how the pair and variant
  are chosen, when a second layer is used. Testable by predicting `emt1..emt4` from inferred
  materials over the corpus.
- Whether a pattern belongs to exactly one material: patterns sit in several `editGroups`
  (`meadow all` and `meadow green`), so the reverse map may be ambiguous.
- The pattern variant rule inside a material and whether a recompute next to an imported area shows
  a seam.
- The `embr` rule, and whether the lane holds hand shading.
- The roughness residue: nodes without a walkable triangle and road nodes; it needs `lmro` or `emmi`
  from the source maps, which the converter drops.
- How many original maps carry `emmi` roads, and how they draw.
- Whether the original editor places shore waves itself and by what rule.
- The `lmco` rule byte for byte, and how many maps change outcome if components replace it.
- That every original job, tribe, good and house name resolves to one IR slug (heroes such as
  `hero_sword_BJARNI`, case variants, the numeric good `49`).
- How many AI lines the converter drops today, and on which maps.
- Whether `mapguid` is unique across maps; only 12 maps of the local IR carry a decoded logic header.
- Names for `soundId` groups and chest contents types, so they can be stored as names.
- Autosave and load cost in a browser on the target laptop (see "Size").
- Whether stored lanes stay consistent with the brush after undo, copy, paste and resize: a test
  should recompute every baked lane over an edited region and compare with a full recompute.
