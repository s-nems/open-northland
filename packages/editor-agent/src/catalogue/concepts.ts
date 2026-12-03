import { SEAT_MAX } from '@open-northland/data';
import type { CatalogueEntry } from './entry.js';

interface Concept {
  readonly name: string;
  readonly sentence: string;
  readonly facts: readonly string[];
  readonly terms: readonly string[];
}

/** How rules and plans run, in short English facts; `checkSeconds` is the game time between passes. */
function concepts(checkSeconds: number): readonly Concept[] {
  return [
    {
      name: 'passes',
      sentence: `The game checks the rules every ${checkSeconds} seconds of game time, in run order: folders in order, the rules of each in order.`,
      facts: [
        "A firing rule's actions run before the next rule is checked.",
        'A rule switched on by an earlier rule is checked in the same pass; by a later rule, in the next pass.',
        "showPage ends the pass once the rest of its rule's actions ran.",
      ],
      terms: ['check', 'clock', 'order', 'interval', 'tick'],
    },
    {
      name: 'require',
      sentence:
        'require says how many conditions must hold: "all", "any", "half" (at least half, rounded up), "none", or "never" (the rule never fires).',
      facts: [
        'Without conditions, "all", "half" and "none" hold and "any" does not.',
        'Every condition is judged on each check, in order. A "never" rule is still judged, so other rules may read it.',
      ],
      terms: ['all', 'any', 'half', 'none', 'never', 'conditions', 'and', 'or'],
    },
    {
      name: 'active',
      sentence:
        'A rule with "active": true is on at the start; any other rule waits until a switchOnRule action switches it on.',
      facts: [
        'A rule that fires is switched off, runs its actions in order, and with repeat switches itself on again.',
        'switchOffRule stops a rule; ruleActive, ruleLastHeld and ruleHolds read another rule.',
      ],
      terms: ['start', 'on', 'off', 'switch', 'activate'],
    },
    {
      name: 'repeat',
      sentence:
        'Without repeat a rule fires once, and again only when a rule switches it on; with repeat it is on again after each firing.',
      facts: [
        'A repeating rule without a timePassed fires on every check while its conditions hold.',
        'timePassed counts from the last switch-on, so it spaces the firings of a repeating rule, under require "all" only.',
        'The editor reads the first timePassed of a repeating rule as its interval (every n seconds) and a timePassed that is last but not alone as a pause (not more often than every n seconds).',
      ],
      terms: ['once', 'every', 'interval', 'pause', 'loop', 'again'],
    },
    {
      name: 'timePassed',
      sentence:
        'timePassed of n seconds holds once n seconds of game time passed since the rule was last switched on, for a rule on at the start since the start.',
      facts: [
        `The rule fires on the next check after that, up to ${checkSeconds} seconds later.`,
        'Switching on a rule that is already on restarts no time.',
      ],
      terms: ['time', 'timer', 'wait', 'delay', 'seconds', 'minutes'],
    },
    {
      name: 'chaining',
      sentence:
        'To run rules one after another, leave the later rule off at the start and end the earlier rule with switchOnRule naming it.',
      facts: [
        "The later rule's timePassed then counts from that switch-on.",
        "setRuleVisible shows the next objective in the mission book; its text is the rule's objective.",
      ],
      terms: ['next', 'sequence', 'follow', 'objective', 'mission', 'switchOnRule'],
    },
    {
      name: 'ending',
      sentence: 'winMatch and loseMatch decide their seat for good; a seat that dies out loses.',
      facts: [
        'On a map with a lobby, while no played rule holds a winMatch or loseMatch and the victory table counts no goods or inhabitants, the seats left standing win once every rival is out, if they are all friends both ways.',
        'One winMatch or loseMatch in any rule that is not skipped turns that default off: the map then ends only by its rules, its victory table and seats dying out.',
      ],
      terms: ['win', 'lose', 'victory', 'defeat', 'end', 'last', 'standing', 'winMatch', 'loseMatch'],
    },
    {
      name: 'groups',
      sentence:
        '"untagged" in a group field is every unit of that kind in no group, of every seat; "none" in a field that gives a group gives none and takes the units out of any.',
      facts: [
        'An action on a group without living members does nothing.',
        'peopleGone, vehiclesGone, buildingsGone and animalsGone hold while the group has no living member, also before anyone joined it.',
        'Placing for, or handing to, a seat nobody plays does nothing.',
      ],
      terms: ['group', 'untagged', 'none', 'keep', 'tag'],
    },
    {
      name: 'seats',
      sentence: `Seats are 0..${SEAT_MAX}. "wild" in a seat field reads as no seat and in a wildSeat field is the owner of wild animals; "every" in an everySeat field is every existing player.`,
      facts: ['"any" is taken only by the seat field of some plan conditions: any seat but the plan\'s own.'],
      terms: ['seat', 'player', 'wild', 'every', 'any'],
    },
    {
      name: 'plan',
      sentence:
        "A computer seat's plan runs beside the game's computer player: conditions held by slot, and tasks that wait for one of them.",
      facts: [
        'A task names its condition by slot, or "always" or "never". defend and attack run while it holds; spawnPeople, setStance and disband run once it holds.',
        'The free soldiers are shared among the defend and attack tasks that hold, by weight. A task whose share is below soldiers.min gets none; soldiers.max caps it.',
        'A defend task with soldiers.min above 0 and no max takes nobody: give it a max, or min 0.',
        'An inactive task never runs.',
        'switchedOff ["military"]: the computer player\'s own army play stops; soldiers stand at their post and serve only the tasks.',
        'planOnly: the computer player is off and only the tasks run. disabled: neither runs.',
        "A rule's setSignal raises a signal; a signalRaised condition of the plan holds while it is raised.",
      ],
      terms: ['ai', 'computer', 'playbook', 'soldiers', 'weight', 'defend', 'attack', 'military', 'task'],
    },
  ];
}

export function conceptEntries(checkSeconds: number): readonly CatalogueEntry[] {
  return concepts(checkSeconds).map(({ name, sentence, facts, terms }) => ({
    section: 'concepts',
    name,
    signature: null,
    sentence,
    example: null,
    notes: facts,
    terms,
    legend: [],
  }));
}
