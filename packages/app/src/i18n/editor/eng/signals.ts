/** `one` for the count 1, `many` for every other; English has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

/** The "Tributes and signals" tab of the Rules stage: its two lists and the tribute and signal forms. */
export const signals = {
  tributes: 'Tributes',
  signals: 'Signals',
  noTributes: 'The map has no tributes yet.',
  noSignals: 'The map has no signals yet.',
  addMenu: {
    tribute: {
      name: 'Tribute',
      hint: 'A payment in goods a player makes in the diplomacy window.',
    },
    signal: {
      name: 'Signal',
      hint: 'A sign to a computer player, which its plan waits for.',
    },
  },
  asks: '{amount} × {good}',
  asksMore: { one: 'and {count} other', few: 'and {count} others', many: 'and {count} others' },
  introTitle: 'Tributes and signals',
  intro:
    'A tribute is a payment in goods that a player makes in the diplomacy window. A signal is a sign for a player’s computer: a rule sends it and the computer’s plan waits for it. Pick one from the list or add a new one.',
  tributeName: 'Tribute name',
  signalName: 'Signal name',
  aboutTribute:
    'Only the author sees the name. The game knows this tribute as no. {slot}, which the editor gave it.',
  aboutSignal:
    'Only the author sees the name. The game knows this signal as no. {slot}, which the editor gave it: a computer condition with this number waits for it.',
  tributeLead:
    'The paying player sees the tribute in the diplomacy window as a demand for goods and can pay it. Paying alone changes nothing: something happens only in a rule that waits for the condition "tribute is paid".',
  signalLead:
    'A signal is a sign for the computer of a player. When a rule sends it with the action "send signal", the condition of that computer plan that waits for this number holds, and the computer does what the plan ties to it.',
  usedBy: 'Rules that use it',
  tributeRoles: {
    opens: 'Open it',
    goods: 'Ask for goods',
    paid: 'Wait for the payment',
    withdraws: 'Withdraw it',
  },
  signalRoles: { sends: 'Send it', withdraws: 'Withdraw it' },
  unusedTribute: 'No rule uses this tribute. The player sees it only once a rule opens it.',
  unusedSignal: 'No rule uses this signal.',
  unpaid: 'No rule waits for the payment, so paying changes nothing.',
  addPaidRule: 'Add a rule that waits for the payment',
  paidRuleName: 'After tribute {name} is paid',
  unsent: 'No rule sends this signal: the action "send signal" in a rule sends it.',
  addSendingRule: 'Add a rule that sends it',
  sendingRuleName: 'Send signal {name}',
  neverOpened: 'No rule opens this tribute, so the player never sees it and "is paid" never holds.',
  waits: 'Computers that wait for it',
  wait: '{seat}, condition no. {slot}',
  waitNamed: '{seat}, condition no. {slot} {name}',
  raisedAtStart: 'sent at the start',
  notSent: 'no rule sends it to this player',
  noWaits: 'No computer’s plan waits for this signal.',
  opening: {
    title: 'Add an opening rule',
    openedTitle: 'Opening rule',
    once: 'One rule opens a tribute: every further opening starts it anew, without the goods it asked for.',
    lead: 'A new rule, on at the start, opens this tribute and at once asks for its goods.',
    payer: 'From player',
    payerHint: 'This player pays the tribute.',
    receiver: 'To player',
    receiverHint:
      "In the payer's diplomacy window the tribute stands beside this player, once the payer has met them and no lock hides the pair. This player gets nothing.",
    text: 'Description ({language})',
    textTip: 'The player reads it in the diplomacy window.',
    goods: 'Goods (at most {count})',
    good: 'Good',
    group: 'or another food of its class',
    amount: 'How many',
    goodsFull: 'A tribute asks for at most {count} goods.',
    folder: 'Folder',
    choose: 'Choose',
    missing: 'Missing: {parts}.',
    parts: { payer: 'from player', receiver: 'to player', text: 'description', goods: 'a good' },
    joiner: ', ',
    sameSeat: 'A player cannot pay a tribute to themselves.',
    add: 'Add the opening rule',
    ruleName: 'Open tribute {name}',
    added: 'Added rule {rule} in folder {folder}.',
  },
  deleting: {
    tribute: 'Delete tribute {name}?',
    signal: 'Delete signal {name}?',
    lines: counted('{count} line of the rules uses it.', '{count} lines of the rules use it.'),
    waits: 'The computer conditions that wait for this signal go with it: {conditions}.',
    emptied: 'What waited for them will need filling in: {rows}.',
    counted:
      'This signal cannot be deleted: other conditions count time from the conditions that wait for it: {rows}. Change those first.',
    seatRow: '{seat}, {row}',
    confirmTribute: 'Delete the tribute',
    confirmSignal: 'Delete the signal',
    deletedTribute: 'Deleted tribute {name}.',
    deletedSignal: 'Deleted signal {name}.',
  },
} as const;
