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
  "Writes one scope's scripting, units and players as one undo step: every op is checked first, then all apply or none does.",
  'Arguments: ops; note (names the undo step); scope; request_id (send one with every write: a retry with it gets the first answer); dry_run.',
  'An op is {"op", "type", "id" | "as", "if_match"?, "value"?}; the fields of an entity go inside value. A create\'s "as": "$name" stands for its new id in the other ops. Line ops (add_lines, set_fields, remove_line) edit lines of one stored rule; plan row ops one row of a plan; recipe writes ready-made rules.',
  `Example: ${JSON.stringify(EXAMPLE)}`,
  'More: search_catalogue concepts "ops", "lineOps", "planOps", "ifMatch", "names", "answers"; each type\'s value in "entities", line kinds in "conditions" and "actions". A refusal applies nothing and names what would work.',
].join('\n');
