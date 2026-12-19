import {
  BUTTON_ICONS,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
} from '@open-northland/data';
import { CHECKS } from '@open-northland/editor/check';
import { NEW_BUTTON_ICON } from '@open-northland/editor/rules';
import { ROUTE_NODES_MAX, ROUTE_NODES_MIN } from '@open-northland/map-format';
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

/** The warnings whose findings are about the whole map, as the editor's check table declares them. */
const MAP_WIDE_CHECKS: readonly string[] = Object.entries(CHECKS).flatMap(([id, definition]) =>
  definition.severity === 'warning' && 'aboutMap' in definition ? [id] : [],
);

const PLACE_NOTE = 'A place stays on the node it is written at; take it from find_spots.';
const SEAT_PLACE_NOTE =
  'With perSeat true each seat has a place of its own on node, or on the node its seatNodes row gives it; a patch\'s seatNodes is the whole list, [] or null takes every row off, and perSeat false takes them off too. See concepts "each seat".';
/** What a thing each seat has one of takes, in an entity's value. */
const PER_SEAT = 'perSeat?: true for one for each seat';

/** Each type apply_edits writes: the value its create takes, what its other ops take, and an op. */
const ENTITIES: readonly EntityText[] = [
  {
    name: 'rule',
    value:
      '{label?, folder? = the last, seats?: [seats] it runs for, a run of its own each, active? = true, visible? = false, objective?: a text, objectiveCounter?: a counter its %d prints, objectiveCountdown?: {"seconds": s} its %t prints, objectiveSeat?: the one seat that sees the objective, or "thisSeat", skip? = false, require? = "all", repeat? = false | true | {"every": s} | {"pause": s}, conditions? = [], actions? = []}',
    sentence: 'a rule: when its conditions hold, its actions run',
    example: { op: 'patch', type: 'rule', id: 'r4', value: { active: false, repeat: { every: 30 } } },
    notes: [
      'replace writes it whole as read_script detail "full" prints it, with if_match; line ops edit single lines; move puts it in a folder or before or after a rule.',
      'With seats its seat fields take "thisSeat", the seat of each run; a patch\'s seats null or [] makes it run once. See concepts "each seat".',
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
    value: `{node: "hx,hy", follows?: a group id, ${PER_SEAT}, seatNodes?: [{seat, node}], label?}`,
    sentence: 'a place of one node, or, with follows, the node a group stands on',
    example: { op: 'create', type: 'point', as: '$gate', value: { node: '40,22', label: 'Gate' } },
    notes: [PLACE_NOTE, SEAT_PLACE_NOTE],
  },
  {
    name: 'area',
    value: `{node: "hx,hy", range, follows?: a group id, ${PER_SEAT}, seatNodes?: [{seat, node}], label?}`,
    sentence: 'a place of the nodes within range hexes of node, or, with follows, of where a group stands',
    example: { op: 'create', type: 'area', as: '$beach', value: { node: '4,2', range: 2, label: 'Beach' } },
    notes: [PLACE_NOTE, SEAT_PLACE_NOTE],
  },
  {
    name: 'square',
    value: '{node: "hx,hy", range, label?}',
    sentence: 'a place of the nodes up to range hexes to each side of node',
    example: { op: 'patch', type: 'square', id: 'sq2', value: { range: 6 } },
    notes: [PLACE_NOTE],
  },
  {
    name: 'route',
    value: `{nodes: ["hx,hy", ...] ${ROUTE_NODES_MIN}..${ROUTE_NODES_MAX} in walking order, label?}`,
    sentence:
      'a place of nodes in order that groups of people and of vehicles sent along it (sendGroup with the route in destination) and a patrol of a plan go through',
    example: {
      op: 'create',
      type: 'route',
      as: '$road',
      value: { nodes: ['40,22', '52,30', '60,44'], label: 'Road' },
    },
    notes: [
      'A patch\'s nodes is the whole list in its new order. Each node stays where it is written; take them from find_spots, for "person" or {"vehicle": type} (a ship\'s route lies on water), as a march passes by a node no way leads to.',
    ],
    terms: ['route', 'path', 'waypoint', 'waypoints', 'march', 'patrol', 'road'],
  },
  {
    name: 'group',
    value: `{kind: "people" | "vehicles" | "buildings" | "animals", label?, members?: [placed unit ids], ${PER_SEAT}}`,
    sentence:
      'a group of units, which lines name; its kind stays for good and its id carries it: gp, gv, gb or ga and a number the server assigns',
    example: {
      op: 'create',
      type: 'group',
      as: '$guard',
      value: { kind: 'people', label: 'Guard', members: ['u12', 'u13'] },
    },
    notes: [
      "members writes each listed unit's group, as a unit's group patch does; a patch's members is the whole list, so members it leaves out leave the group. A unit this batch creates joins through its own group field.",
      "With perSeat true each seat's group holds the members of that seat.",
    ],
  },
  {
    name: 'unit',
    value: `{kind: "person" | "building" | "vehicle" | "signpost", seat, at: "hx,hy" | {"near": "hx,hy" | a place id | {"seat": n}, "max_distance"? = ${DEFAULT_MAX_DISTANCE} (at most ${MAX_DISTANCE})}, group?, label?}; a person adds job, tribe? = the seat's, count? = 1 (at most ${MAX_UNIT_COUNT}); a building adds building (a houseType or house), level? = the one it is raised at; a vehicle adds vehicle (a vehicleType), tribe? = the seat's`,
    sentence: "a unit of a seat on the map, standing where the editor's placement takes it",
    example: {
      op: 'create',
      type: 'unit',
      value: { kind: 'person', seat: 1, job: 'carrier', at: { near: { seat: 1 } }, count: 5, group: 'gp2' },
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
    sentence: "a signal that lines send to a seat's plan; its id sg<n> is its slot of the game's",
    example: { op: 'create', type: 'signal', as: '$attack', value: { label: 'Attack' } },
  },
  {
    name: 'tribute',
    value: `{label?, ${PER_SEAT}}`,
    sentence:
      "a tribute: an offer lines open, price and read the payment of; its id tr<n> is its slot of the game's",
    example: { op: 'create', type: 'tribute', as: '$toll', value: { label: 'Toll' } },
    notes: [
      "A patch takes label and perSeat. With perSeat true it takes a slot of the game's for each seat.",
    ],
  },
  {
    name: 'counter',
    value: `{label?, start? = 0, values?: [{value, label}], option?: {title, choices: [{value, title}]}, shared? = false, ${PER_SEAT}}`,
    sentence:
      'a counter: a whole number of the match that lines set, change by an amount, compare and show; its id ct<n> is the next past the largest; with shared true it is sc<n>, one counter the main map and every sub-map read and write',
    example: { op: 'create', type: 'counter', as: '$waves', value: { label: 'Waves beaten', start: 0 } },
    notes: [
      'A patch takes label, start, values, option and perSeat. values names values the editor then offers by name ("sword" for 1); lines store the number.',
      "option lets the player pick the start in the game's menu before the map starts: 2 to 8 choices, each a value and a text id that titles it, on counters of the main map only, 16 at most; null takes it off.",
      'Shared counters are created, patched and deleted in calls on scope main; a sub-map call only names them.',
      "With perSeat true each seat's counter starts at start: it gives no option, and a shared counter takes no perSeat.",
    ],
    terms: ['counter', 'variable', 'score'],
  },
  {
    name: 'button',
    value: `{label?, text: a text id, hint?: a text id, icon? = "${NEW_BUTTON_ICON}", pinned? = false, once? = false, cooldownSeconds?: 1..${MISSION_BUTTON_MAX_COOLDOWN_SECONDS}, shownAtStart? = false, cost?: 1..${MISSION_BUTTON_MAX_COST_GOODS} of {good, amount}}`,
    sentence:
      'a button: a command of the map that rules show a seat and the seat presses to fire the rules waiting for its buttonPressed; its id bt<n> is the next past the largest',
    example: {
      op: 'create',
      type: 'button',
      as: '$help',
      value: { label: 'Help', text: 't3', icon: 'horn' },
    },
    notes: [
      'text is its caption and hint the longer text its hover shows: create the text first in the same batch and name it by its $name. A patch takes every key; null takes a hint, a cooldown or a cost off.',
      `icon is one of ${BUTTON_ICONS.join(', ')}.`,
      "cost names each good of the data pack once with a whole amount: a press a rule answered takes them from the seat's houses, and a seat that cannot pay sees the button greyed with its price. Without a cost a press is free.",
    ],
    terms: ['button', 'press', 'click', 'shortcut', 'command', 'cost', 'price'],
  },
  {
    name: 'question',
    value: `{label?, title: a text id, text?: a text id, picture?: a picture file's asset id, answers: ${MISSION_QUESTION_MIN_ANSWERS}..${MISSION_QUESTION_MAX_ANSWERS} of {text: a text id, icon?}, computerAnswer?: 1..the number of answers}`,
    sentence:
      'a question: something the map asks a seat with askQuestion and takes back unanswered with closeQuestion, which the player sees as a choice; the seat picks one of its answers, which fires the rules waiting for its questionAnswered of that answer; its id q<n> is the next past the largest',
    example: {
      op: 'create',
      type: 'question',
      as: '$druid',
      value: {
        label: 'Druid',
        title: 't3',
        answers: [
          { text: 't4', icon: 'sword' },
          { text: 't5', icon: 'bow' },
        ],
      },
    },
    notes: [
      "title is its heading, text the longer text under it and each answer's text its words: create the texts first in the same batch and name them by their $names.",
      'picture is a picture file of the map shown beside the words, such as the portrait of the one who speaks: find_things kinds ["file"] lists them, and apply_edits adds no file.',
      "A patch takes every key; answers replaces the whole list, and questionAnswered lines name an answer by its place, from 1, so a list too short for an answer a questionAnswered waits for is refused: change those lines in the same batch. null takes the text, the picture, the computerAnswer or an answer's icon off.",
      `An answer's icon is one of ${BUTTON_ICONS.join(', ')}.`,
    ],
    terms: ['question', 'answer', 'choice', 'option', 'pick', 'dialogue', 'decision', 'picture', 'portrait'],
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
      '{label, layout: [blocks]}, blocks from index 0 as find_things detail "json" prints a page: title and body {text, align?: "justify" | "center" | "right", color?: "dark" | "red" | "white" | "dimmed"}, signature {text}, speech {speaker, text}, picture {asset}, film {asset}, voice {assets: {"<language>": asset}}, blank {lines}, view {shows: {kind: "node", hx, hy} | {kind: "person" | "portrait", group: a people group}}; a text field takes a text id, $name or {"<language>": "words"}',
    sentence: 'a briefing page',
    example: {
      op: 'create',
      type: 'page',
      as: '$intro',
      value: {
        label: 'Intro',
        layout: [
          { kind: 'title', text: { eng: 'The raid' }, align: 'center' },
          { kind: 'body', text: 't3' },
          { kind: 'speech', speaker: { eng: 'Bjarni' }, text: { eng: 'Ready the boats.' } },
          { kind: 'blank', lines: 1 },
          { kind: 'view', shows: { kind: 'node', hx: 40, hy: 22 } },
          { kind: 'view', shows: { kind: 'portrait', group: 'gp1' } },
          { kind: 'picture', asset: '<asset id>' },
          { kind: 'film', asset: '<asset id>' },
          { kind: 'voice', assets: { eng: '<asset id>' } },
          { kind: 'signature', text: { eng: 'Your jarl' } },
        ],
      },
    },
    notes: [
      'picture, film and voice take the asset id of a file of the map of that kind: a picture, a film (the book shows its poster) or a recording, as find_things kinds ["file"] lists them. apply_edits adds no files: the author adds them in the editor. A view node comes from find_spots.',
      'A converted page holds converted ({"<language>": [blocks]}) instead of layout; a replace keeps its form.',
      'A patch takes label and blocks: [{"index", "language"?, "field"?, "expect", "words"}], one block\'s words in one language; expect is its words now unless if_match is sent (find_things text_like prints them exactly).',
    ],
  },
  {
    name: 'stance',
    value: '{stance: "friend" | "neutral" | "enemy", mutual?: true}, id "from->to"',
    sentence: 'the stance one seat holds toward another at the start; a pair nothing writes is neutral',
    example: { op: 'patch', type: 'stance', id: '2->0', value: { stance: 'enemy', mutual: true } },
    notes: [
      "patch is its only op; mutual writes to->from alike. The format has no teams: allies are friend both ways, enemies enemy. A plan's attack band attacks only buildings of a seat its own seat holds as enemy.",
    ],
    terms: ['relation', 'diplomacy', 'ally', 'team'],
  },
  {
    name: 'ending',
    value:
      '{choice: "eliminate" | "ownRules"} | {choice: "goods", goods: [{good, amount}]} | {choice: "inhabitants" | "soldiers", amount} | {choice: "timeLimit", seconds, outcome: "won" | "lost"} | {choice: "mainBuilding", buildings?: [{seat, unit}]}, and edited?: "keep" | "remove"; id "ending", or leave id out',
    sentence: "how the main map's match ends, as the editor's ending choice writes it",
    example: { op: 'replace', type: 'ending', if_match: '<etag>', value: { choice: 'soldiers', amount: 50 } },
    notes: [
      "replace with the etag read_players prints is its only op; main map only. A skirmish offers no timeLimit. A scenario's choice writes one rule in a folder of its own, a skirmish's a victory table row; eliminate on a skirmish and ownRules write none.",
      "mainBuilding writes on either kind a rule per seat that loses it once its building falls, each building watched through a group of its own, and on a scenario a rule that wins the human seat once every rival with a building lost. A seat's building may be any seat's: seats that share one lose together. Without buildings each seat gets its first headquarters; a seat left out of a given list has none.",
      'Where the author changed what the editor wrote, edited says whether it stays as an ordinary folder or goes. Other rules that declare a win (winMatch) or a loss (loseMatch) stay as they are.',
    ],
    terms: ['victory', 'win', 'lose', 'goal'],
  },
  {
    name: 'mode',
    value: '{of?: map id, title: {"<language>": "words"}, description?}; id "mode", or leave id out',
    sentence: "the name of the main map's rules, and the map it is a mode of",
    example: {
      op: 'replace',
      type: 'mode',
      if_match: '<etag>',
      value: { of: '<map id>', title: { eng: 'Hard winter' } },
    },
    notes: [
      'main map only. replace sets it or rewrites it (if_match from read_players); patch rewrites top-level keys of one that is set; delete takes it out.',
    ],
    terms: ['variant', 'ruleset'],
  },
  {
    name: 'start',
    value:
      'id papers: {rows: [{seat, kind: "indulgence" | "placeAny" | "placeHouse" | "placeStockedHouse" | "buildPermit" (+ houseType) | "learnPermit" (+ job) | "producePermit" (+ good)}]}; id bans: {rows: [{seat, tribe, kind: "job" | "houseType" | "good", and that field}]}; id weather: {rows: [{kind: "rain" | "snow" | "sand", min: {hx, hy}, max: {hx, hy}, density: 0..10000}]}',
    sentence: "a list of the start's settings, written whole",
    example: {
      op: 'replace',
      type: 'start',
      id: 'bans',
      if_match: '<etag>',
      value: { rows: [{ seat: 1, tribe: 'viking', kind: 'job', job: 'druid' }] },
    },
    notes: ['replace with the etag read_players prints is its only op.'],
    terms: ['papers', 'bans', 'weather', 'permit'],
  },
  {
    name: 'plan',
    value:
      'id: the seat\'s number. replace: the whole plan {disabled?, planOnly?, switchedOff?, civilians?, idleArea?, conditions, tasks} as read_players detail "full" prints it, with if_match. Row ops: add_condition {id, as?: "$name", value: a row without its id}, add_task {id, value}, set_condition and set_task {id, index, expect, set}, remove_condition and remove_task {id, index, expect}',
    sentence: "a computer seat's plan: conditions by id and the tasks they switch on",
    example: { op: 'add_condition', id: 2, as: '$t20', value: { kind: 'timeSinceStart', seconds: 1200 } },
    notes: [
      'search_catalogue in "plan" gives each row kind. A task\'s condition, a combined condition\'s conditions and a delay\'s of take a condition\'s id ("c3"), the signal of a signal condition ("sg1"), or a $name of an earlier add_condition; all but of also "always" or "never". The server assigns a new condition\'s id, its lowest free slot, and prints it; a signalRaised is named by its signal and takes its slot. A replace writes each condition\'s id.',
      "A new row starts from the editor's defaults (soldiers min 1 max 10, weight 10); set fields override them. A soldiers max of 0 writes no cap, a flag of false takes it off. An index reads the plan as earlier ops of the batch leave it.",
      'Only a computer or mapAi seat takes a plan; the first plan of a computer seat makes it mapAi. remove_condition is refused while a task, a combined condition or a delay names it.',
      "A spawnPeople task written without tribe takes its seat's tribe, in add_task and in a replace.",
    ],
    terms: ['computer', 'ai', 'attack', 'defend', 'condition', 'task'],
  },
  {
    name: 'check',
    value:
      '{"intended": true | false, "subjects"?: ["r12", "$wave", "seat 2", ...]}, an id get_problems lists',
    sentence: "a check's warnings in the scope, marked intended as the check list does",
    example: {
      op: 'patch',
      type: 'check',
      id: 'rules.neverSwitchedOn',
      value: { intended: true, subjects: ['r12'] },
    },
    notes: [
      'patch is its only op. subjects names the things or seats whose warnings it marks or unmarks: ids, $names of the batch, "seat N"; left out, every warning of the check in the scope.',
      `These checks are about the whole map, never one thing, so they take no subjects and a mark hides every warning of them, later ones too: ${MAP_WIDE_CHECKS.join(', ')}.`,
    ],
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
