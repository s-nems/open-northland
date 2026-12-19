import { DEFAULT_RESPONSE_CHARS } from '../budget/index.js';
import { MAX_NOTE_CHARS } from '../edits/envelope.js';
import { OBJECT_KINDS } from '../ports/index.js';
import { NODE_FORMS } from '../reads/args.js';
import { LABELS_ABOVE_RULES } from '../reads/script.js';
import { MAX_UNIT_ROWS } from '../reads/things.js';
import { MAX_SPOT_PLACES } from '../spots/covering.js';
import {
  DEFAULT_MAX_DISTANCE,
  DEFAULT_MIN_DENSITY,
  DEFAULT_SPOT_COUNT,
  MAX_DISTANCE,
  MAX_SPOT_COUNT,
} from '../spots/tool.js';
import { DEFAULT_DENSITY_HEXES, MAX_DENSITY_HEXES } from '../terrain/density.js';
import { GRID_COLUMNS, GRID_LABEL_EVERY, GRID_ROWS } from '../terrain/grid.js';
import { MAX_AROUND } from '../terrain/tool.js';
import type { Concept } from './concepts.js';

/** How each tool takes its arguments and what its answers hold: the fine print the tool descriptions
 *  point to, each findable by its name and the argument words an agent writes. */
export function toolConcepts(): readonly Concept[] {
  return [
    {
      name: 'ops',
      sentence:
        'apply_edits takes a list of ops, each {"op", "type", "id" | "as", "if_match"?, "value"?}; every op is checked first, then all apply as one undo step or none does.',
      facts: [
        'create: "as": "$name" names the new entity for the other ops of the call (concept names); the server assigns ids.',
        'replace: a whole rule as read_script detail "full" prints it, or a page as find_things detail "json" prints it, with if_match (concept ifMatch).',
        "patch: writes the fields given; null clears a label, an objective, its counter or countdown, or a unit's group.",
        'delete: refused while rules, plans or pages name the entity, listing them; "uses": "remove_lines" also removes the rule lines naming it, a whole action row each. A unit takes "uses": "leave_empty" instead.',
        'move (a rule; type may be left out): to "folder" (at its end), "before" or "after" a rule, or folder with one of them.',
        "Line ops add_lines, set_fields and remove_line edit one rule's lines (concept lineOps); plan row ops edit one seat's plan (concept planOps).",
        'recipe (no type): {"op": "recipe", "recipe", "params", "as"?, "folder"?, "expand"?} writes ready-made rules as plain ops of the batch; search_catalogue in "recipes" gives their params and examples.',
        'A rule takes one replace or delete, or a patch then line ops, each on what earlier ops left.',
        'The fields of an entity go inside value. Each type\'s value, what its patch and delete take, and an example op: search_catalogue in "entities".',
        'A line is {"kind", fields}; an optional field left out takes the neutral value its signature shows. A text field or objective takes a text id, a $name, or the words ({"eng": "..."}): a new text, or its old one rewritten where nothing else names it.',
        `note (1..${MAX_NOTE_CHARS} characters) names the undo step. request_id: a retry with the same id and arguments gets the first answer, not a second write; send one with every write.`,
        'dry_run: true checks the batch and answers what it would write, applying nothing, and ends with a token: {"apply": token, "note"?, "request_id"?} commits that batch once while the scope\'s documents and the rev stand as checked (else unknownToken, scopeChangedSinceCheck or mapChangedSinceCheck); a map change or the session ending forgets it.',
      ],
      terms: [
        'op',
        'create',
        'replace',
        'patch',
        'delete',
        'move',
        'recipe',
        'batch',
        'value',
        'request_id',
        'dry_run',
        'apply',
        'token',
        'note',
        'uses',
        'remove_lines',
        'leave_empty',
        'apply_edits',
      ],
    },
    {
      name: 'lineOps',
      sentence:
        "Line ops edit one stored rule's lines in place, without if_match, keeping a player's edit of the rule; they take no type.",
      facts: [
        '{"op": "add_lines", "id", "conditions"?, "actions"?, "at"?} appends lines, or inserts them in front of line at of one list.',
        '{"op": "set_fields", "id", "list", "index", "expect": {"kind", fields}, "set": {fields}} changes fields of the line expect matches.',
        '{"op": "remove_line", "id", "list", "index", "expect"} removes the line, or the action row it starts.',
        'list is "conditions" or "actions"; index counts from 0 as in the JSON arrays of read_script detail "full"; expect names the kind and any fields to check, and a line that differs is refused with what stands there.',
        'A multi-line action row is addressed by its first line ("row:" in read_script detail "full"). Each op reads the rule as the earlier ops of the batch left it.',
        'Example: {"op": "set_fields", "id": "r4", "list": "actions", "index": 2, "expect": {"kind": "spawnPeople"}, "set": {"count": 12}}',
      ],
      terms: [
        'add_lines',
        'set_fields',
        'remove_line',
        'line',
        'index',
        'expect',
        'list',
        'insert',
        'append',
      ],
    },
    {
      name: 'planOps',
      sentence:
        'Plan row ops edit one row of a seat\'s plan at a time; "type": "plan" may be left out and id is the seat\'s number.',
      facts: [
        'add_condition {id, as?: "$name", value: a row without its id}; add_task {id, value}; set_condition and set_task {id, index, expect, set}; remove_condition and remove_task {id, index, expect}.',
        "Each row's index and each condition's id (c<n>, or sg<n> for a signal condition) come from read_players with seat; the server assigns a new condition's id; an add_condition's $name works only in ops after it.",
        'A replace writes the whole plan with if_match. search_catalogue in "plan" gives each row kind, entity plan the rest.',
        'Example: {"op": "set_task", "id": 2, "index": 0, "expect": {"kind": "attack"}, "set": {"weight": 20}}',
      ],
      terms: [
        'add_condition',
        'add_task',
        'set_condition',
        'set_task',
        'remove_condition',
        'remove_task',
        'plan',
        'row',
        'slot',
      ],
    },
    {
      name: 'ifMatch',
      sentence:
        'if_match is the etag a read or an answer printed for an entity: replace needs it; patch, delete and move check it when given.',
      facts: [
        'A stale one is refused (stale) with the entity as it stands: write from that.',
        'read_script detail "full", find_things detail "json" (a page) and read_players print etags; an apply_edits answer prints the new etag of each entity it wrote.',
        'Line ops and plan row ops take none: their expect checks the one line or row.',
      ],
      terms: ['if_match', 'etag', 'stale', 'version', 'conflict'],
    },
    {
      name: 'names',
      sentence:
        'A create\'s "as": "$name" stands for the id the server gives the new entity, in every other op and field of the same call.',
      facts: [
        "A create's $name works in any op order; an add_condition's only in ops after it.",
        'A $name is "$" then a letter or "_", then letters, digits or "_"; two creates may not share one.',
        'The answer maps each $name to its id ("names: $beach=a3"); later calls write the id.',
        'A recipe op\'s "as" names what the recipe creates for the later ops.',
      ],
      terms: ['$name', 'as', 'name', 'alias', 'placeholder', 'new'],
    },
    {
      name: 'answers',
      sentence:
        "Every answer but search_catalogue's starts with a header: map | scope | rev | your steps the player undid | the player's edits since your last call.",
      facts: [
        'rev rises by one whenever an answer finds the map unlike at the answer before (a write, an edit, an undo or a redo) and never falls: your write answers rev 5, the player undoes it, your next answer says rev 6; an undo and its redo both between two answers leave it.',
        `A list cut at about ${DEFAULT_RESPONSE_CHARS.toLocaleString('en')} characters ends with a cursor: pass it with the same other arguments to read on.`,
        'An apply_edits refusal starts "Nothing was applied." and lists every problem (path, code, what you sent, what would work); alike rows fold after two. Fix every row and resend the whole call.',
        'An applied batch answers the undo step, the $name map, each created or replaced entity whole, a row per op that edited a rule, page or unit in place ("old -> new" fields, "+" or "-" lines) with its new etag, notes, and the check problems the batch changed. Sent right after its dry run, or applied by its token, it lists ids and etags instead; read_script or find_things with ids prints them.',
      ],
      terms: ['header', 'rev', 'cursor', 'refusal', 'answer', 'result', 'undo', 'paging'],
    },
    {
      name: 'details',
      sentence:
        'read_script prints each rule by detail: "labels" its line kinds, "summary" its English sentence, "full" the sentence with its etag and JSON, "flow" the order its rules follow each other in.',
      facts: [
        `labels: \`r12 [on, visible] "label": when tributePaid -> spawnPeople ×16\`, the default for uses_of, similar_to or over ${LABELS_ABOVE_RULES} rules without ids; summary otherwise.`,
        'summary: each thing named is followed by its id; alike actions print once ("actions[2..17]: 16 × ..."); "player N" is "seat": N.',
        'Where a sentence counts otherwise than the JSON, the stored value follows: `info line 1 ("infoLine": 0)`; a stored value with a meaning of its own, such as a range covering the whole map, reads as that meaning.',
        'full: the JSON to write back; repeat folds the pacing timePassed: false, true, {"every": s} or {"pause": s}. Every index printed is one of that JSON\'s arrays; "row:" marks action lines edited as one.',
        "flow: from the entry points (rules on at the start, rules a seat's plan switches on, a sub-map's rules on entry) each rule with its trigger and what it switches on or off, shows, signals, opens or enters, the rules it switches on indented under it; loops, dead ends and objectives never shown are marked. ids are the roots to follow; folder and query narrow the rules followed.",
      ],
      terms: ['detail', 'labels', 'summary', 'full', 'flow', 'json', 'sentence', 'pacing', 'stored', 'order'],
    },
    {
      name: 'filters',
      sentence: 'The filters of read_script and of find_things combine with AND.',
      facts: [
        'read_script query reads each word as a line kind, an id (the rules naming it) or a word of labels, texts and sentences; a rule must hold all, else the nearest are given.',
        'read_script kinds: rules holding a line of any of them. where: fields one line of those kinds holds, {"seat": 1}, {"seat": {"not": 1}}, {"houseType": "tower*"} (a prefix). fields: ["point", "seat"] prints only those fields of the lines.',
        'read_script state: the rule\'s own fields, {"objective": true, "active": false}; repeat true is any repeat. uses_of: the rules naming an id. similar_to: the rules of the same line kinds as a rule, each with the values it sets otherwise, as a converted map repeats a mechanic per seat, which one rule with seats writes once (concepts "each seat").',
        "find_things seat: units of that seat and groups with a member of it. within {node, distance}: places (a route by any of its nodes), units and groups (by a member) at most distance hexes from node. label_like: part of a label, name, page title, tribute's text or unit's content name. text_like: part of the words of a text or a page block, any language. unused: things nothing names, a group also without members. uses_of: the things a rule names, and the files it plays.",
        `find_things rows: id, kind, label, node and range, a group's members, a tribute's texts, prices and paying rules, a counter's start, a text with the languages it misses, and "used by" (none for units: rules reach them through their group). Over ${MAX_UNIT_ROWS} units are counted by seat and kind.`,
        "find_things kinds [\"file\"]: the files of the whole map, whatever the scope, the ids a page's picture, film and voice blocks and a line's film or recording take: asset id, kind (picture, recording, film, subtitles), label or its number among the files, size, a film's poster and subtitle languages, and every scope's users. The tools add, change and remove no file; the author does in the editor.",
        'find_things detail "full", best with ids: a text in every language, a page\'s blocks by index, every rule of a tribute, a group\'s members; "json": a page as a replace takes it, with its etag. blocks: [145] or {"from": 140, "to": 150}. language: texts and pages in that language, default the main one, or "all".',
      ],
      terms: [
        'query',
        'kinds',
        'where',
        'state',
        'fields',
        'uses_of',
        'similar_to',
        'seat',
        'within',
        'label_like',
        'text_like',
        'unused',
        'language',
        'blocks',
        'narrow',
      ],
    },
    {
      name: 'anchors',
      sentence:
        'An anchor (near, reachable_from, same_continent_as and avoid[].near of find_spots, near of read_terrain) is a node, a place, a continent, a seat or a node between two of them.',
      facts: [
        `A node, written ${NODE_FORMS} (every tool taking a node takes each); a place id (its centre, a route's first node); a continent or water body id such as "c3" (its centre); {"seat": n}: its headquarters, else its first unit.`,
        '{"between": [a, b], "at"?: 0..1, "along"?: "line"}: the node at that share (half by default) of the walk joining a and b, or of the straight line with "along": "line".',
        "reachable_from keeps the spots a person walks to from it; avoid keeps those more than distance hexes off each anchor, off each node of a route (default an area's range, a square whole, else 0).",
        'Example: {"near": {"between": [{"seat": 0}, {"seat": 1}]}, "reachable_from": {"seat": 0}}',
      ],
      terms: ['anchor', 'near', 'between', 'along', 'avoid', 'reachable_from', 'same_continent_as', 'centre'],
    },
    {
      name: 'spots',
      sentence:
        "find_spots gives the legal nodes nearest an anchor first, by the editor's own placement; the same call gives the same nodes.",
      facts: [
        'for: "person"; "point" (any node; on: land or water); {"building": a houseType, "set"? and "variant"? (a look of search_catalogue "house"; left out, the look the builder\'s people raise), "stage"?, "seat"? (who builds, default near\'s)}; {"vehicle": a vehicleType} (a ship on water, a cart on land); {"area": range} (all nodes within range on land, or water with on; its centre fits a person).',
        `Defaults: max_distance ${DEFAULT_MAX_DISTANCE} (at most ${MAX_DISTANCE}), count ${DEFAULT_SPOT_COUNT} (at most ${MAX_SPOT_COUNT}). min_spacing: hexes between spots. min_body_nodes: the least nodes of the spot's continent or water body.`,
        "A spot gives its node, hexes from near, steps from reachable_from, its body and size, and a building's door; building spots never overlap. With none it counts rejections per requirement and names the nearest node where all but one hold, by the first reason found there.",
        `among: {"objects": ${OBJECT_KINDS.map((kind) => `"${kind}"`).join(' | ')}, "min_density"? (share of nodes, default ${DEFAULT_MIN_DENSITY}), "within"? (hexes, default ${DEFAULT_DENSITY_HEXES}, at most ${MAX_DENSITY_HEXES})} keeps spots where that share of the nodes round it anchor such an object, as for a forest: {"objects": "tree"}. A tree anchors one node and keeps its neighbours, so a dense wood reads about 25%.`,
        `A spot names the places covering it that a plan defends, attacks or watches or a rule's condition reads, at most ${MAX_SPOT_PLACES}. avoid takes {"near", "distance"?} or {"defended_by": seat | "others"}: the places that seat's plan defends, or any plan but the searching seat's (the seat of for, else of near; every plan where neither names one).`,
        'blocked splits by what takes the node: trees, rocks, deposits and other object kinds, another building\'s walls or margin, a unit standing there, or the editor\'s placement rule. A building needs every node of its footprint (a headquarters about 128) free, so one tree under its margin rejects the anchor; "ground that takes no building" is ground a person may walk but nobody may build on.',
      ],
      terms: [
        'spot',
        'node',
        'building',
        'vehicle',
        'person',
        'ship',
        'cart',
        'count',
        'max_distance',
        'min_spacing',
        'among',
        'avoid',
        'defended_by',
        'forest',
        'wood',
        'tree',
        'density',
      ],
    },
    {
      name: 'terrain',
      sentence: `read_terrain looks at one node (at), or a box or around an anchor up to ${MAX_AROUND} hexes, read-only.`,
      facts: [
        "at: the node's neighbours, ground, material, height, continent, road, landscape object, units, building walls or door, whether a person, a building's walls, a cart and a ship may stand (else why, naming what blocks it), and the places covering it.",
        `box, around: node count, shares a person may stand on, blocked (by what), steep and water, the nodes a building's walls or only its margin may take and what takes the rest, the densest trees (the node whose ${DEFAULT_DENSITY_HEXES}-hex disc anchors most), height range, continents, objects by kind, units by seat and kind, buildings and places with ids. grid true adds a character map up to ${GRID_COLUMNS} x ${GRID_ROWS} with hy labels per row, hx labels every ${GRID_LABEL_EVERY} columns and a legend.`,
      ],
      terms: ['ground', 'grid', 'height', 'steep', 'water', 'road', 'box', 'around', 'object', 'stand'],
    },
    {
      name: 'catalogue',
      sentence:
        'search_catalogue puts entries whose names the query spells whole first, then entries by the words matched; with no match it gives the nearest names by spelling.',
      facts: [
        'A line kind prints its signature ("?" marks an optional field and its neutral value), its sentence, a JSON example and notes; the legend of the value types it names follows once, and later answers leave out the lines already given unless legend is true.',
        'An empty query lists the section "in", or the sections without one.',
      ],
      terms: ['search', 'legend', 'signature', 'section', 'listing', 'example'],
    },
  ];
}
