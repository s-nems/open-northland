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
  "Writes one scope's rules, folders, places, groups, signals, tributes and texts as one undo step: every op is checked first, then all apply or none does. One call is one intent the player could undo as a whole; send unrelated changes as separate calls.",
  `Arguments: ops, note (one line of 1..${MAX_NOTE_CHARS} characters; the undo step takes it), scope ("main" or a sub-map id; required on a map with sub-maps), request_id (send one with every write: a retry with the same id and arguments gets the first answer, not a second write), dry_run (true: answer what would be written, applying nothing).`,
  'An op is {"op", "type", "id" | "as", "if_match"?, "value"?}. Types and their values:',
  '- rule: label, folder (default: the last), active (true), visible (false), objective (a text), skip (false), require ("all"), repeat (false, true, {"every": s} or {"pause": s}), conditions ([]), actions ([]).',
  '- folder: label. point: node ("hx,hy" on the map), label. area, square: node, range, label.',
  "- group: kind (people, vehicles, buildings or animals; kept for good), label. signal, tribute: label. The server picks a group's number and a signal's or tribute's slot.",
  '- text: {"<language>": "words"} in the languages get_map_overview lists; the main one is required.',
  'Ops:',
  '- create: "as": "$name". The server assigns the id; $name stands for it in every other op and field of the call, and the answer maps each $name to its id.',
  '- replace: a whole rule as read_script detail "full" prints it, with "if_match".',
  '- patch: the fields given; null clears a label or objective.',
  '- delete: refused while rules, plans or pages name the entity, listing them; "uses": "remove_lines" removes the rule lines naming it, a whole action row each. A folder\'s rules join the folder before it.',
  '- move (a rule; type may be left out): to "folder" (at its end), "before" or "after" a rule, or folder with one of them.',
  "Line ops (type may be left out) edit one rule's lines with no if_match, so they keep a player's edit of it:",
  '- {"op": "add_lines", "id", "conditions"?, "actions"?, "at"?} appends, or inserts in front of line at of one list.',
  '- {"op": "set_fields", "id", "list", "index", "expect": {"kind", fields}, "set": {fields}} changes fields of the line expect matches.',
  '- {"op": "remove_line", "id", "list", "index", "expect"} removes it, or the action row it starts.',
  'Indexes count as read_script prints the lists. One rule takes one replace or delete, or a patch and line ops: the patch first, then the line ops in order, each on the rule the ones before left.',
  'A line is {"kind", fields}; search_catalogue gives each kind\'s fields, and an optional field left out takes the neutral value its signature shows. A text field or objective takes a text id, a $name, or the words ({"eng": "..."}): a new text, or its old one rewritten where nothing else names it.',
  "Ids are bare or qualified by the call's scope (r12, main:r12); a scope's lines name its own ids only. if_match is the etag a read or an answer printed; replace needs it, patch, delete and move check it when given. A mismatch is refused as stale with the entity as it stands now.",
  'A refusal starts "Nothing was applied." and lists every problem: where in your arguments (ops[2].value.actions[0].job), a code, what you sent and what would work. Fix them all and send the whole call again. "busy" means the player is mid-edit: do not poll, ask them to finish.',
  'The answer starts with the undo step and the $name map, then each written entity with its new etag, notes on how values read back, and the check problems the batch added, removed or changed.',
  `Example: ${JSON.stringify(EXAMPLE)}`,
].join('\n');
