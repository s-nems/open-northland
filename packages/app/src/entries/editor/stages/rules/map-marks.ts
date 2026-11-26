import {
  NAMED_SEAT_PLAYER,
  type Place,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import type { ScriptIndex } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type MapMarks, type MemberMark, NO_MARKS, type PlaceMark } from '../../marks/layer.js';
import type { MapPick } from '../../shell/armed.js';
import type { FormPoint } from './addons/form.js';
import type { MapNames } from './names.js';
import { usedThings } from './opened/links.js';

/** The map the Reguły stage draws its marks on and picks places and members from. */
export interface RulesMap {
  /** Show `marks` in place of the ones shown before. */
  show(marks: MapMarks): void;
  /** Arm the map for `pick`, ending any pick armed before. */
  arm(pick: MapPick): void;
  /** End the armed pick as cancelled. */
  cancel(): void;
  /** End the armed pick once its owner is done with it, without calling it cancelled. */
  release(): void;
  /** The colour the map gives an owner. */
  ownerColour(player: number): number;
}

/** The map as the stage's picks use it: a pick lasts while the rule, the tab and the script it was armed
 *  for stay, unless the pick made the change itself. */
export interface GuardedMap extends RulesMap {
  /** Run `change`, an edit the armed pick makes, which keeps it armed. */
  own(change: () => void): void;
  /** Cancel the armed pick once what it was armed for changed. */
  check(): void;
}

/**
 * `map` with its picks bound to `context` (the open rule, the tab, the script): a pick armed for one
 * rule's line never lands in another rule, in a line that moved, or in a group an undo took away.
 */
export function guardPicks(map: RulesMap, context: () => readonly unknown[]): GuardedMap {
  let armedFor: readonly unknown[] | null = null;
  let owning = false;
  const same = (a: readonly unknown[], b: readonly unknown[]): boolean =>
    a.length === b.length && a.every((each, at) => each === b[at]);
  const cancel = (): void => {
    armedFor = null;
    map.cancel();
  };
  return {
    show: (marks) => map.show(marks),
    ownerColour: (player) => map.ownerColour(player),
    arm(pick) {
      map.arm({
        ...pick,
        picked(at, size) {
          if (!pick.stays) armedFor = null;
          pick.picked(at, size);
        },
        cancelled() {
          armedFor = null;
          pick.cancelled();
        },
      });
      armedFor = context();
    },
    cancel,
    release() {
      armedFor = null;
      map.release();
    },
    own(change) {
      owning = true;
      try {
        change();
      } finally {
        owning = false;
        if (armedFor !== null) armedFor = context();
      }
    },
    check() {
      if (armedFor !== null && !owning && !same(armedFor, context())) cancel();
    },
  };
}

/** The unit kinds a dot marks round; the others are squares. */
const ROUND_KINDS: ReadonlySet<string> = new Set(['person', 'animal']);

/** A place as its mark shows it: its size, and its name or, without one, where it lies. */
function placeMark(place: Place, label: string, lit: boolean): PlaceMark {
  const size = place.kind === 'area' ? place.range : place.kind === 'square' ? place.half : 0;
  return { kind: place.kind, hx: place.hx, hy: place.hy, size, label, lit };
}

export interface RuleMarksDeps {
  readonly map: RulesMap;
  readonly index: ScriptIndex;
  readonly names: MapNames;
  readonly script: () => ScriptDocument;
  readonly words: EditorMessages['rules'];
  /** How a place without a name reads. */
  readonly where: (place: Place) => string;
}

/** What the map shows for the Reguły stage, kept up to date. */
export interface RuleMarks {
  /** Show the places and groups of rule `id`, none for null. */
  showRule(id: RuleId | null): void;
  /** Show `mark` lit beside them: a place being picked or typed, a range being typed; null for none. */
  preview(mark: PlaceMark | null): void;
  /** Light group `id`'s members while they are picked; null for none. */
  lightGroup(id: string | null): void;
  /** Show the points of the form that shows in place of the rule's, or with null the rule's again. */
  showForm(points: readonly FormPoint[] | null): void;
}

/**
 * The open rule's places and the placed members of its groups on the map (UI.md "Opened rule": a
 * selected rule draws its places at once, labelled with their names), and what a pick or a typed value
 * shows while it is made.
 */
export function createRuleMarks(deps: RuleMarksDeps): RuleMarks {
  let rule: RuleId | null = null;
  let previewed: PlaceMark | null = null;
  let lit: string | null = null;
  let form: readonly PlaceMark[] | null = null;

  const membersOf = (groups: ReadonlyMap<string, string>): MemberMark[] => {
    const members: MemberMark[] = [];
    const labelled = new Set<string>();
    for (const unit of deps.script().units) {
      if (!('group' in unit) || unit.group === undefined) continue;
      const label = groups.get(unit.group);
      if (label === undefined) continue;
      const first = !labelled.has(unit.group);
      labelled.add(unit.group);
      members.push({
        hx: unit.hx,
        hy: unit.hy,
        round: ROUND_KINDS.has(unit.kind),
        colour: deps.map.ownerColour(unit.seat === 'wild' ? NAMED_SEAT_PLAYER : unit.seat),
        label: first ? label : null,
        lit: unit.group === lit,
      });
    }
    return members;
  };

  const draw = (): void => {
    if (form !== null) {
      const shown = previewed === null ? form : [...form, previewed];
      deps.map.show(shown.length === 0 ? NO_MARKS : { places: shown, members: [] });
      return;
    }
    const places: PlaceMark[] = [];
    const groups = new Map<string, string>();
    for (const thing of rule === null || deps.index.rule(rule) === undefined
      ? []
      : usedThings(deps.index, deps.names, rule)) {
      if (thing.kind === 'place') {
        places.push(placeMark(thing.place, thing.place.label ?? deps.where(thing.place), false));
      } else {
        const { group } = thing;
        groups.set(
          group.id,
          group.label ?? formatMessage(deps.words.slots.groupNumber, { number: group.number }),
        );
      }
    }
    const litGroup = lit === null ? undefined : deps.names.group(lit);
    if (litGroup !== undefined && !groups.has(litGroup.id)) {
      groups.set(
        litGroup.id,
        litGroup.label ?? formatMessage(deps.words.slots.groupNumber, { number: litGroup.number }),
      );
    }
    const shown = previewed === null ? places : [...places, previewed];
    const members = membersOf(groups);
    deps.map.show(shown.length === 0 && members.length === 0 ? NO_MARKS : { places: shown, members });
  };

  return {
    showRule(id) {
      rule = id;
      draw();
    },
    preview(mark) {
      previewed = mark;
      draw();
    },
    lightGroup(id) {
      lit = id;
      draw();
    },
    showForm(points) {
      form =
        points?.map(({ label, point }) => ({
          kind: 'point',
          hx: point.x,
          hy: point.y,
          size: 0,
          label,
          lit: false,
        })) ?? null;
      draw();
    },
  };
}
