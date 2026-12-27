import type { ScriptEffect, UiControl } from '@open-northland/data';
import type { ANIMAL_TRAITS, CHEST_CONTENTS, NumberSourceKind } from '@open-northland/map-format';
import type {
  ActionKind,
  ConditionKind,
  GOAL_ROWS,
  NegatedKind,
  RESULT_ROWS,
  RuleCategory,
  Shortcut,
  Trait,
  TraitPreset,
} from '../catalogue.js';

/** A text in each plural form the game's catalogues use; a language without plurals repeats one. */
export interface CountForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

type FormOf<Row> = Row extends { readonly counted: string } ? CountForms : string;
type TemplateOf<Row> = Row extends {
  readonly readings: { readonly names: readonly (infer Name extends string)[] };
}
  ? { readonly [N in Name]: FormOf<Row> }
  : FormOf<Row>;

/**
 * One language's rule words, as the app's editor catalogue writes them: a template for every goal
 * and result, in the shape its catalogue row asks for, so a kind without one is a compile error.
 * A template names a line's fields as `{field}`; `[...]` is a part shown only while the one field in
 * it holds another value than its neutral one.
 */
export interface RuleVocabulary {
  readonly goals: { readonly [Op in ConditionKind]: TemplateOf<(typeof GOAL_ROWS)[Op]> };
  /** The conditions `NEGATED_GOALS` names, read as failing, each in the shape of its own template. */
  readonly negated: { readonly [Op in NegatedKind]: TemplateOf<(typeof GOAL_ROWS)[Op]> };
  readonly results: { readonly [Op in ActionKind]: TemplateOf<(typeof RESULT_ROWS)[Op]> };
  /** Read from the fields of the shortcut's first line. */
  readonly shortcuts: { readonly [S in Shortcut]: string };
  /** `timePassed` by its role in a rule; its own template reads the time since the rule was switched on. */
  readonly time: {
    /** In a rule on at start that nothing switches on again. */
    readonly afterStart: string;
    /** The interval of a repeating rule. */
    readonly every: string;
    /** The last condition of a repeating rule without an interval. */
    readonly pause: string;
    /** `afterStart` read as failing: less play has passed than its time. */
    readonly notYet: string;
  };
  /** The whole rule: `{conditions}`, `{actions}` and the lifted `{time}`. `half` and `none` list
   *  several conditions and end the list before the actions start. */
  readonly rule: {
    readonly all: string;
    readonly any: string;
    readonly half: string;
    readonly none: string;
    /** The one condition of a rule that requires none, its kind without words of its own as failing,
     *  read behind words that deny it. */
    readonly notSo: string;
    /** A negated `{condition}` of a kind without words of its own as failing, read behind words that
     *  deny it where it stands among the others. */
    readonly notCondition: string;
    readonly atStart: string;
    readonly onSwitch: string;
    readonly afterTime: string;
    readonly afterTimeWhen: string;
    readonly every: string;
    readonly everyWhen: string;
    /** Follows the conditions of a rule with a pause. */
    readonly pause: string;
    /** A rule whose conditions can never be met, without an ending: `{actions}` only. */
    readonly never: string;
    readonly empty: string;
    /** A divider an author wrote between rules, which does nothing. */
    readonly divider: string;
    /** Leads the sentence of a rule for each seat: `{seats}`, the seats it runs for. */
    readonly forSeats: string;
  };
  /** How a rule row's short form leads with the first condition of a rule that requires none: under
   *  `none` beside other conditions, under `notSo` alone without words of its own as failing. */
  readonly short: {
    readonly none: string;
    readonly notSo: string;
  };
  readonly joiners: {
    readonly and: string;
    readonly or: string;
    /** Between the conditions the „co najmniej połowa” and „żaden” leads list. */
    readonly list: string;
    /** Between actions, which run in order. */
    readonly next: string;
  };
  /** A number read from the map, by its kind: its `name` as a picker lists it; the words it reads `as` in
   *  the place of a number, after „ustaw licznik na” as well as after „co najmniej”; and how it `reads`
   *  with its fields, `{source}` standing for `as`. */
  readonly sources: {
    readonly [K in NumberSourceKind]: { readonly name: string; readonly as: string; readonly reads: string };
  };
  /** What the equip lines folded into a line that gives people hand out, read after its words. */
  readonly equipment: {
    /** `[...]` around `{equipment}`, the goods, shown while the line has any. */
    readonly part: string;
    /** A good given more than once: `{amount}` times `{good}`. */
    readonly counted: string;
  };
  readonly endings: {
    readonly once: string;
    readonly repeat: string;
    /** A repeating rule no time paces, which fires at every check, `{time}` apart, while it holds. */
    readonly repeatUnpaced: string;
  };
  readonly values: {
    /** A seat: `{number}`, then `{name}`, the authored or colour name. */
    readonly seat: string;
    readonly wild: string;
    readonly every: string;
    /** The seat a rule for each seat runs for, as it reads after the language's word for a seat. */
    readonly thisSeat: string;
    /** Whose units a counting info line counts, as they read in its sentence: the reader's own, and
     *  those of the seats at enemy stance with the reader. */
    readonly ownUnits: string;
    readonly enemyUnits: string;
    /** A name the author gave. */
    readonly quoted: string;
    /** Every unit of a kind never given a group, of every player, one word per kind: `{number}`, the
     *  group number it stands for. */
    readonly untaggedPeople: string;
    readonly untaggedVehicles: string;
    readonly untaggedBuildings: string;
    readonly untaggedAnimals: string;
    /** No group, where a line gives one: `{number}`, the group number it stands for. */
    readonly noGroup: string;
    /** The groups what a count counts leaves, as the object of the verb its `leave` reading ends in. */
    readonly ownGroups: string;
    /** A person of another people than his seat's: `{figure}`, then `{people}`. */
    readonly ofPeople: string;
    /** A monster in a form not its people's own: `{monster}`, then the `{form}` it takes. */
    readonly monsterForm: string;
    /** A civilian `{figure}` whose name the other sex shares, as a girl or as a boy. */
    readonly female: string;
    readonly male: string;
    /** A place without a name, by its node and range. */
    readonly point: string;
    readonly area: string;
    readonly square: string;
    /** A route without a name, by its first node `{x}`, `{y}` and its last `{toX}`, `{toY}`. */
    readonly route: string;
    readonly hexes: CountForms;
    /** A time of the game: whole minutes, seconds under a minute, or both. */
    readonly minutes: string;
    readonly seconds: string;
    readonly minutesSeconds: string;
    /** A limit of `{count}`, as it stands before what it limits. */
    readonly limit: string;
    /** A limit that takes every one there is, in the place of {@link limit}. */
    readonly all: string;
    /** The most hexes a seat's eyes see, `{count}`, and the sight of a seat no line limits. */
    readonly sightRange: CountForms;
    readonly normalSight: string;
    /** A rule without a name, by its run number. */
    readonly rule: string;
    /** A rule with a name, by its run `{number}` and its quoted `{name}`, as the rule chooser names it. */
    readonly namedRule: string;
    /** A group, tribute or signal without a name, by the `{number}` the script knows it by. */
    readonly numbered: string;
    /** A counter every map shares, by its `number` without a name. */
    readonly sharedNumbered: string;
    /** A weather density, as the `{percent}` of the full density it gives. */
    readonly density: string;
    /** A tint, by its `{colour}` as `#rrggbb`. */
    readonly tint: string;
    /** The tint that takes a tint off, the ground showing its own colour. */
    readonly noTint: string;
    /** No clothing laid over a person: the look the game gives him. */
    readonly ownLook: string;
    /** A shapeshift into the person's own form: back into their own body. */
    readonly ownForm: string;
    /** A chest's contents type that hands out nothing. */
    readonly emptyChest: string;
    /** A place without a name that follows `{group}`. */
    readonly following: string;
    /** The whole map, in the place of an area a source counts in. */
    readonly wholeMap: string;
    /** A sound that has no place: it sounds alike wherever the view stands. */
    readonly everywhere: string;
    /** The music the map or sub-map lists, which a line plays again. */
    readonly mapMusic: string;
    readonly campaignMap: string;
    readonly noText: string;
    /** Between the items of a list of traits or chest kinds. */
    readonly list: string;
    /** Bits of a behaviour mask no trait names, as `{mask}`. */
    readonly otherTraits: string;
    /** An empty mask of traits or chest kinds. */
    readonly none: string;
  };
  /** A human's behaviour, by trait and by preset. */
  readonly traits: { readonly [T in Trait | TraitPreset]: string };
  readonly animalTraits: { readonly [K in keyof typeof ANIMAL_TRAITS]: string };
  readonly chests: { readonly [K in keyof typeof CHEST_CONTENTS]: string };
  /** The interface controls a highlight names, as the player sees them. */
  readonly controls: { readonly [C in UiControl]: string };
  readonly effects: { readonly [E in ScriptEffect]: string };
  readonly categories: { readonly [C in RuleCategory]: string };
  /** The names of the things a picker entry's filled example names: a point „Plaża”, a group „Fala”. */
  readonly examples: {
    readonly point: string;
    readonly area: string;
    readonly square: string;
    readonly route: string;
    readonly people: string;
    readonly vehicles: string;
    readonly buildings: string;
    readonly animals: string;
    readonly rule: string;
    readonly tribute: string;
    readonly button: string;
    readonly question: string;
    /** The words of the example question's answer the example names. */
    readonly questionAnswer: string;
    readonly signal: string;
    readonly counter: string;
    readonly page: string;
    readonly text: string;
    readonly subMap: string;
    readonly recording: string;
    readonly film: string;
  };
  readonly plan: PlanVocabulary;
  readonly search: {
    /** Words for the kind of entry, which alone match nothing. */
    readonly kindWords: string;
    /** Everyday words an author of this language searches by. */
    readonly goals: { readonly [Op in ConditionKind]?: string };
    readonly results: { readonly [Op in ActionKind]?: string };
  };
}

/**
 * The words of a computer seat's plan: a template per condition and task, named
 * by the row's fields as `{field}`. A combined condition's `{conditions}` stands for its conditions in a
 * list; a task's `{condition}` for when it runs, as `when` words it. A range condition reads `others` for
 * every seat but its own, and a delay reads whether its condition came true or ceased to be.
 */
export interface PlanVocabulary {
  readonly conditions: {
    readonly always: string;
    readonly timeSinceStart: string;
    readonly randomTimeSinceStart: string;
    readonly timerCycle: string;
    readonly combined: string;
    readonly delayedChange: { readonly activation: string; readonly deactivation: string };
    readonly stanceIs: string;
    readonly someoneInArea: { readonly seat: string; readonly others: string };
    readonly buildingInArea: { readonly seat: string; readonly others: string };
    readonly seatMet: string;
    readonly seatDiedOut: string;
    readonly soldierCount: string;
    readonly signalRaised: string;
    readonly seatAttacked: string;
    readonly goodsAmount: string;
    readonly inhabitantCount: string;
    /** `{tally}` reads a word of `tallies`. */
    readonly casualtyCount: string;
    /** `{comparison}` reads a word of `comparisons`. */
    readonly counterIs: string;
    readonly forceInArea: string;
    readonly seatDefenceless: string;
    readonly enemyNearBuildings: string;
  };
  readonly tasks: {
    readonly defend: string;
    readonly attack: string;
    readonly spawnPeople: string;
    readonly setStance: string;
    readonly disband: string;
    /** `{on}` reads `partsOn` or `partsOff`, `{parts}` the words of `parts` in a list. */
    readonly setParts: string;
    readonly switchOnRule: string;
    readonly attackSeat: string;
    /** `[...]` holds `{pauseSeconds}`. */
    readonly patrol: string;
    readonly build: string;
    /** `[...]` holds `{vehicleType}`. */
    readonly landing: string;
    /** `{archers}` reads `fullCrew` while the task names no count. */
    readonly manTowers: string;
  };
  /** What a flag adds after the row's words while it is on. */
  readonly flags: {
    readonly sticky: string;
    readonly enemiesOnly: string;
    readonly soldiersOnly: string;
    readonly finishedOnly: string;
    readonly raisedAtStart: string;
    readonly once: string;
    /** A task that never runs. */
    readonly inactive: string;
  };
  /** How a combined condition counts its conditions. */
  readonly require: {
    readonly all: string;
    readonly any: string;
    readonly not: string;
    readonly either: string;
  };
  /** When a task runs: while or once `{condition}` holds, through the whole match, or never. */
  readonly when: {
    readonly lasting: string;
    readonly once: string;
    readonly alwaysLasting: string;
    readonly alwaysOnce: string;
    /** A task that acts each time `{condition}` turns true. */
    readonly each: string;
    readonly never: string;
  };
  readonly values: {
    /** A condition without a name, by its `{number}` in the plan's list. */
    readonly condition: string;
    readonly always: string;
    readonly never: string;
    /** A reference to a slot no condition of the plan holds. */
    readonly missingCondition: string;
    /** Every seat but the plan's own, which a range condition counts. */
    readonly otherPlayer: string;
    readonly anyHouse: string;
    /** A signal the map does not hold. */
    readonly noSignal: string;
    /** A task's soldiers without a cap. */
    readonly noCap: string;
    /** The soldiers' orders the game's words do not name. */
    readonly ordersNone: string;
    readonly ordersFlee: string;
    readonly partsOn: string;
    readonly partsOff: string;
    /** A landing that names no ship type takes any ship. */
    readonly anyShip: string;
    /** The towers' crew that names no count: every post of each tower. */
    readonly fullCrew: string;
  };
  /** A casualty condition's tally since the map's start. */
  readonly tallies: {
    readonly peopleLost: string;
    readonly soldiersLost: string;
    readonly peopleKilled: string;
  };
  /** How a counter condition compares. */
  readonly comparisons: { readonly atLeast: string; readonly atMost: string; readonly equal: string };
  /** The parts of the computer player a task turns on or off, as a sentence lists them. */
  readonly parts: {
    readonly collectResources: string;
    readonly guideBuild: string;
    readonly homeExpansion: string;
    readonly houseBuild: string;
    readonly military: string;
    readonly roadBuild: string;
  };
}
