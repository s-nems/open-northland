import { MAX_UNIT_COUNT } from '../edits/units/value.js';
import { DEFAULT_MAX_DISTANCE, MAX_DISTANCE } from '../spots/index.js';
import type { CatalogueEntry } from './entry.js';

interface EntityText {
  readonly name: string;
  readonly value: string;
  readonly sentence: string;
  readonly example: unknown;
  readonly notes?: readonly string[];
  readonly terms?: readonly string[];
}

const PLACE_NOTE = 'A place stays on the node it is written at; take it from find_spots.';

/** Each type apply_edits writes: the value its create takes, what its other ops take, and an op. */
const ENTITIES: readonly EntityText[] = [
  {
    name: 'rule',
    value:
      '{label?, folder? = the last, active? = true, visible? = false, objective?: a text, skip? = false, require? = "all", repeat? = false | true | {"every": s} | {"pause": s}, conditions? = [], actions? = []}',
    sentence: 'a rule: when its conditions hold, its actions run',
    example: { op: 'patch', type: 'rule', id: 'r4', value: { active: false, repeat: { every: 30 } } },
    notes: [
      'replace writes it whole as read_script detail "full" prints it, with if_match; line ops edit single lines; move puts it in a folder or before or after a rule.',
    ],
  },
  {
    name: 'folder',
    value: '{label}',
    sentence: 'a folder of rules',
    example: { op: 'create', type: 'folder', as: '$waves', value: { label: 'Attack waves' } },
    notes: ["A deleted folder's rules join the folder before it."],
  },
  {
    name: 'point',
    value: '{node: "hx,hy", label?}',
    sentence: 'a place of one node',
    example: { op: 'create', type: 'point', as: '$gate', value: { node: '40,22', label: 'Gate' } },
    notes: [PLACE_NOTE],
  },
  {
    name: 'area',
    value: '{node: "hx,hy", range, label?}',
    sentence: 'a place of the nodes within range hexes of node',
    example: { op: 'create', type: 'area', as: '$beach', value: { node: '4,2', range: 2, label: 'Beach' } },
    notes: [PLACE_NOTE],
  },
  {
    name: 'square',
    value: '{node: "hx,hy", range, label?}',
    sentence: 'a place of the nodes up to range hexes to each side of node',
    example: { op: 'patch', type: 'square', id: 'q2', value: { range: 6 } },
    notes: [PLACE_NOTE],
  },
  {
    name: 'group',
    value: '{kind: "people" | "vehicles" | "buildings" | "animals", label?}',
    sentence: 'a group of units, which lines name; its kind stays for good',
    example: { op: 'create', type: 'group', as: '$guard', value: { kind: 'people', label: 'Guard' } },
    notes: ["A unit joins it through the unit's group field."],
  },
  {
    name: 'unit',
    value: `{kind: "person" | "building" | "vehicle" | "signpost", seat, at: "hx,hy" | {"near": "hx,hy" | a place id | {"seat": n}, "max_distance"? = ${DEFAULT_MAX_DISTANCE} (at most ${MAX_DISTANCE})}, group?, label?}; a person adds job, tribe? = the seat's, count? = 1 (at most ${MAX_UNIT_COUNT}); a building adds building (a houseType or house), level? = the one it is raised at; a vehicle adds vehicle (a vehicleType), tribe? = the seat's`,
    sentence: "a unit of a seat on the map, standing where the editor's placement takes it",
    example: {
      op: 'create',
      type: 'unit',
      value: { kind: 'person', seat: 1, job: 'carrier', at: { near: { seat: 1 } }, count: 5, group: 'g2' },
    },
    notes: [
      'An exact at is refused where the unit may not stand, naming why and the nearest node that takes it; near takes the nearest legal node to the anchor, count that many distinct ones. Units of one batch never stand on each other; what the batch deletes or moves away frees its ground.',
      'A patch takes at, seat, group (null: none), level, job and label; kind, tribe and type stay, so delete and create another. An animal takes only group and label.',
      'delete is refused for the last member of a group that lines name, and for a seat\'s last headquarters unless the batch creates another; "uses": "leave_empty" deletes it all the same, the group kept empty.',
      'Without ground from the host a create or a move is refused (terrainUnavailable); a label or group patch still applies.',
    ],
    terms: ['person', 'building', 'vehicle', 'signpost', 'soldier', 'headquarters', 'place', 'spawn'],
  },
  {
    name: 'signal',
    value: '{label?}',
    sentence: 'a signal slot that lines send to a seat and read',
    example: { op: 'create', type: 'signal', as: '$attack', value: { label: 'Attack' } },
  },
  {
    name: 'tribute',
    value: '{label?}',
    sentence: 'a tribute slot: an offer lines open, price and read the payment of',
    example: { op: 'create', type: 'tribute', as: '$toll', value: { label: 'Toll' } },
  },
  {
    name: 'text',
    value: '{"<language>": "words"}, in the map\'s languages, the main one required',
    sentence: 'a text that lines, objectives and pages show',
    example: { op: 'patch', type: 'text', id: 't3', value: { eng: 'Hold the bridge' } },
    notes: ['A patch writes the languages given; "" takes one away.'],
  },
  {
    name: 'page',
    value:
      '{label, layout: [blocks]}: blocks as find_things ids detail "full" lists them, from index 0; title, body and signature take "text", speech "speaker" and "text": a text id, $name or {"<language>": "words"}',
    sentence: 'a briefing page',
    example: {
      op: 'patch',
      type: 'page',
      id: 'pg1',
      value: { blocks: [{ index: 1, language: 'eng', expect: 'Long ago.', words: 'Long, long ago.' }] },
    },
    notes: [
      'A converted page holds converted ({"<language>": [blocks]}) instead of layout; a replace keeps its form.',
      'A patch takes label and blocks: [{"index", "language"?, "field"?, "expect", "words"}], one block\'s words in one language; expect is its words now unless if_match is sent.',
    ],
  },
  {
    name: 'check',
    value: '{"intended": true | false}, an id get_problems lists',
    sentence: "a check's warnings in the scope, marked intended as the check list does",
    example: { op: 'patch', type: 'check', id: 'rules.neverSwitchedOn', value: { intended: true } },
    notes: ['patch is its only op.'],
  },
];

/** The types apply_edits writes, as the catalogue lists them. */
export function entityEntries(): readonly CatalogueEntry[] {
  return ENTITIES.map(({ name, value, sentence, example, notes = [], terms = [] }) => ({
    section: 'entities',
    name,
    signature: value,
    sentence,
    example: JSON.stringify(example),
    notes,
    terms,
    legend: [],
  }));
}
