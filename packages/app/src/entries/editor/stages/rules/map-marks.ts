import {
  type Group,
  NAMED_SEAT_PLAYER,
  type Place,
  type RuleId,
  type ScriptDocument,
  type Unit,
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
  /** Draw `mark`, a place picked or typed now, apart from the others; null for none. */
  preview(mark: PlaceMark | null): void;
  /** Bring node `(hx, hy)` into view where the map does not show it. */
  reveal(hx: number, hy: number): void;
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
    preview: (mark) => map.preview(mark),
    reveal: (hx, hy) => map.reveal(hx, hy),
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

/** The placed units of each group, read again only when the units change. */
function membersByGroup(): (units: ScriptDocument['units']) => ReadonlyMap<string, readonly Unit[]> {
  let held: ScriptDocument['units'] | undefined;
  let byGroup = new Map<string, Unit[]>();
  return (units) => {
    if (units === held) return byGroup;
    held = units;
    byGroup = new Map();
    for (const unit of units) {
      if (!('group' in unit) || unit.group === undefined) continue;
      const members = byGroup.get(unit.group) ?? [];
      members.push(unit);
      byGroup.set(unit.group, members);
    }
    return byGroup;
  };
}

/**
 * The open rule's places and the placed members of its groups on the map (UI.md "Opened rule": a
 * selected rule draws its places at once, labelled with their names), and what a pick or a typed value
 * shows while it is made, which the map draws apart. The marks are made again only when the rule, the
 * script, the lit group or the form's points changed.
 */
export function createRuleMarks(deps: RuleMarksDeps): RuleMarks {
  let rule: RuleId | null = null;
  let lit: string | null = null;
  let form: readonly PlaceMark[] | null = null;
  let drawnFrom: readonly unknown[] = [];
  const membersOf = membersByGroup();
  const groupName = (group: Group): string =>
    group.label ?? formatMessage(deps.words.slots.groupNumber, { number: group.number });

  const members = (groups: readonly Group[]): MemberMark[] => {
    const byGroup = membersOf(deps.script().units);
    return groups.flatMap((group) =>
      (byGroup.get(group.id) ?? []).map((unit, at) => ({
        hx: unit.hx,
        hy: unit.hy,
        round: ROUND_KINDS.has(unit.kind),
        colour: deps.map.ownerColour(unit.seat === 'wild' ? NAMED_SEAT_PLAYER : unit.seat),
        label: at === 0 ? groupName(group) : null,
        lit: group.id === lit,
      })),
    );
  };

  const draw = (): void => {
    const from = [rule, deps.script(), lit, form];
    if (from.every((each, at) => each === drawnFrom[at])) return;
    drawnFrom = from;
    if (form !== null) {
      deps.map.show(form.length === 0 ? NO_MARKS : { places: form, members: [] });
      return;
    }
    const places: PlaceMark[] = [];
    const groups: Group[] = [];
    const things =
      rule === null || deps.index.rule(rule) === undefined ? [] : usedThings(deps.index, deps.names, rule);
    for (const thing of things) {
      if (thing.kind === 'place')
        places.push(placeMark(thing.place, thing.place.label ?? deps.where(thing.place), false));
      else groups.push(thing.group);
    }
    const litGroup = lit === null ? undefined : deps.names.group(lit);
    if (litGroup !== undefined && !groups.includes(litGroup)) groups.push(litGroup);
    const shown = groups.length === 0 ? [] : members(groups);
    deps.map.show(places.length === 0 && shown.length === 0 ? NO_MARKS : { places, members: shown });
  };

  return {
    showRule(id) {
      rule = id;
      draw();
    },
    preview: (mark) => deps.map.preview(mark),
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
