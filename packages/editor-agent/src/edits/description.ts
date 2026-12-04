import { MAX_NOTE_CHARS } from './envelope.js';

const EXAMPLE = {
  note: 'Add the beach quest',
  ops: [
    { op: 'create', type: 'area', as: '$beach', value: { node: '4,2', range: 2, label: 'Beach' } },
    {
      op: 'create',
      type: 'rule',
      as: '$arrive',
      value: {
        label: 'Bjarni reaches the beach',
        active: false,
        conditions: [{ kind: 'peopleInArea', people: 'g1', area: '$beach' }],
        actions: [{ kind: 'showInfoText', seat: 0, infoLine: 0, text: { eng: 'Bjarni is at the beach' } }],
      },
    },
    { op: 'add_lines', id: 'r1', actions: [{ kind: 'switchOnRule', rule: '$arrive' }] },
  ],
};

/** The example batch the description shows, which applies to an English map holding group g1, rule r1
 *  and node 4,2. */
export const EXAMPLE_BATCH: unknown = EXAMPLE;

export const APPLY_EDITS_DESCRIPTION = [
  "Writes one scope's rules, folders, places, groups, units, signals, tributes, texts, briefing pages, check marks and players (stance, ending, module, start, plan; read_players prints them) as one undo step: every op is checked first, then all apply or none does.",
  `Arguments: ops, note (1..${MAX_NOTE_CHARS} characters, names the undo step), scope, request_id (a retry with the same id and arguments gets the first answer, not a second write: send one with every write), dry_run.`,
  'An op is {"op", "type", "id" | "as", "if_match"?, "value"?}. Each type\'s value, what its patch and delete take, and an example op: search_catalogue in "entities" (an empty query lists every type).',
  'Ops:',
  '- create: "as": "$name" stands for the new id in every other op and field of the call.',
  '- replace: a whole rule as read_script detail "full" prints it, or a page, with "if_match".',
  "- patch: the fields given; null clears a label, an objective or a unit's group.",
  '- delete: refused while rules, plans or pages name the entity, listing them; "uses": "remove_lines" removes the rule lines naming it, a whole action row each. A unit takes "uses": "leave_empty" instead.',
  '- move (a rule; type may be left out): to "folder" (at its end), "before" or "after" a rule, or folder with one of them.',
  "Line ops (no type) edit one rule's lines without if_match, keeping a player's edit of it:",
  '- {"op": "add_lines", "id", "conditions"?, "actions"?, "at"?} appends, or inserts in front of line at of one list.',
  '- {"op": "set_fields", "id", "list", "index", "expect": {"kind", fields}, "set": {fields}} changes fields of the line expect matches.',
  '- {"op": "remove_line", "id", "list", "index", "expect"} removes it, or the action row it starts.',
  'Indexes count as read_script prints the lists. A rule takes one replace or delete, or a patch then line ops, each on the rule the ones before left.',
  'Plan row ops (type plan, id the seat) work alike: add_condition (with "as": "$name"), add_task, set_condition, set_task, remove_condition, remove_task.',
  'A line is {"kind", fields}; search_catalogue gives each kind\'s fields, and an optional field left out takes the neutral value its signature shows. A text field or objective takes a text id, a $name, or the words ({"eng": "..."}): a new text, or its old one rewritten where nothing else names it.',
  "Every node written comes from find_spots or another answer; a unit stands only where the editor's placement takes it, and a refusal names the nearest node that does.",
  'if_match is the etag a read or answer printed: replace needs it, patch, delete and move check it when given; a stale one is refused with the entity as it stands.',
  'A refusal starts "Nothing was applied." and lists every problem (path, code, what you sent, what would work); alike rows fold after two.',
  'The answer: the undo step, the $name map, each created or replaced entity whole, one row per op that edited a rule, page or unit in place (fields "old -> new", or a line\'s sentence added "+" or removed "-") with the new etag on the last, notes, and the check problems the batch changed.',
  `Example: ${JSON.stringify(EXAMPLE)}`,
].join('\n');
