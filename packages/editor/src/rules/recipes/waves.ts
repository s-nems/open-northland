import { MISSION_SPAWN_HUMANS, type PeopleIndex, type Seat, type SubMapId } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  type GroupId,
  MAX_LONG_LIST_ENTRIES,
  type RuleId,
} from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { figureFor } from './figures.js';
import {
  type FolderChoice,
  type GroupChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeRule,
  writeRecipe,
} from './writer.js';

/** Editor design value: the most waves a set number of waves writes, one rule each. */
export const MAX_WAVES = 20;
const SECONDS_PER_HOUR = 3600;
/** The shortest time between two waves: an hour of the largest waves, as many men as one line places,
 *  brings no more men than a map holds placed units (the format's unit cap). */
export const MIN_WAVE_SECONDS = Math.ceil((SECONDS_PER_HOUR * MISSION_SPAWN_HUMANS) / MAX_LONG_LIST_ENTRIES);

/** Men of one profession a wave brings, and the goods each of them is given as he comes, in order. */
export interface Troop {
  readonly job: string;
  readonly amount: number;
  readonly arming?: readonly string[];
}

/** When the waves after the first come: every `interval`, or once nobody of the wave before lives. */
export type WavePace = 'time' | 'died';

/** What „Fale ataków” asks. Times are seconds of play. */
export interface AttackWaves {
  readonly attacker: Seat;
  /** The tribe the men are of; the attacker's own by default. */
  readonly tribe: string;
  readonly troops: readonly Troop[];
  /** Where each wave appears, and the point it marches to; null where it stays where it appears or
   *  walks a route. */
  readonly spawn: PlaceChoice<'point'>;
  readonly target: PlaceChoice<'point'> | null;
  /** The route each wave walks to its end in place of a march to `target`. */
  readonly route?: PlaceChoice<'route'>;
  /** The group the men of every troop without arming join, which the march sends. */
  readonly group: GroupChoice;
  readonly first: number;
  readonly pace: WavePace;
  /** The time between two waves where they come on time. */
  readonly interval: number;
  /** How many waves come, or `endless`. */
  readonly waves: number | 'endless';
}

/** The names the recipe writes in the author's language: its folder's, an endless wave's rule, the
 *  first of endless waves that come first at another time, the `n`-th of a set number, and the group
 *  of the armed men of trade `job`. */
interface WaveNames {
  readonly folder: FolderChoice;
  readonly wave: string;
  readonly first: string;
  readonly numbered: (n: number) => string;
  readonly armed: (job: string) => string;
}

/**
 * „Fale ataków”: each wave gives the attacker its men at the spawn point into the wave's group and sends
 * the group to the target where it has one, the corpus's 146 rules of time, create, send and re-arm, or
 * along the route where it has that; a wave with neither stays where it appears, as 297 rules of the
 * corpus do. Waves on time: endless
 * waves are one repeating rule „Co {interval}”, led by a rule of the first wave that switches it on where
 * the first wave comes at another time; a set number is a chain of rules, each switching on the next.
 * Waves that come once the one before died: the first wave comes on time and switches on the rule that
 * waits for nobody of the wave's groups to live, which repeats where the waves are endless and is a
 * chain of such rules otherwise, as the corpus's 205 rules of a group died and men created do. Men of a
 * troop with arming join a group of their own, which the lines right after their spawn line equip, one
 * line a good, and which marches with the wave: a line equips the whole group, so men of another troop
 * stay out of it, and the troop's men of an earlier wave who still stand take the goods again.
 */
export function attackWaves(
  map: MapContent,
  subMap: SubMapId | null,
  values: AttackWaves,
  names: WaveNames,
  content: PeopleIndex,
): RecipeEdit {
  if (values.waves !== 'endless' && (values.waves < 1 || values.waves > MAX_WAVES))
    throw new RangeError(`rules: attack waves come 1 to ${MAX_WAVES} times, not ${values.waves}`);
  const men = values.troops.reduce((sum, troop) => sum + troop.amount, 0);
  if (men > MISSION_SPAWN_HUMANS)
    throw new RangeError(`rules: a wave brings at most ${MISSION_SPAWN_HUMANS} men, not ${men}`);
  if (values.pace === 'time' && values.interval < MIN_WAVE_SECONDS)
    throw new RangeError(`rules: waves come at most every ${MIN_WAVE_SECONDS} s, not ${values.interval}`);
  if (values.target !== null && values.route !== undefined)
    throw new RangeError('rules: attack waves march to a point or along a route, not both');
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const spawn = writer.place(values.spawn);
    const target = values.target === null ? undefined : writer.place(values.target);
    const route = values.route === undefined ? undefined : writer.place(values.route);
    // The wave's group holds the men of no arming; a wave whose every troop is armed makes none.
    const unarmed = values.troops.some(({ arming = [] }) => arming.length === 0);
    const group = unarmed ? writer.group(values.group, 'people') : undefined;
    const groups = values.troops.map(({ job, arming = [] }) =>
      arming.length === 0 ? group : writer.group({ label: names.armed(job), members: [] }, 'people'),
    );
    const endless = values.waves === 'endless';
    const died = values.pace === 'died';
    const leads = endless && (died || values.first !== values.interval);
    const count = endless ? (leads ? 2 : 1) : values.waves;
    const ids = writer.ruleIds(count);
    if (spawn === null || target === null || route === null || group === null || ids === null) return [];
    const marching = new Set<GroupId>();
    const wave: ActionLine[] = values.troops.flatMap(({ job, amount, arming = [] }, at): ActionLine[] => {
      const people = groups[at];
      if (people === null || people === undefined) return [];
      marching.add(people);
      return [
        {
          kind: 'spawnPeople',
          seat: values.attacker,
          figure: figureFor(writer.script(), values.attacker, values.tribe, job, content),
          point: spawn,
          into: people,
          behavior: [],
          count: amount,
        },
        ...arming.map((good): ActionLine => ({ kind: 'equipPeople', people, good })),
      ];
    });
    const to = target ?? route;
    if (to !== undefined)
      wave.push(
        ...[...marching].map((people): ActionLine => ({ kind: 'sendGroup', group: people, destination: to })),
      );
    /** What a wave after the first waits for: its time, or nobody of the wave's groups alive. */
    const waits = (seconds: number): ConditionLine[] =>
      died
        ? [...marching].map((people): ConditionLine => ({ kind: 'groupGone', group: people }))
        : [{ kind: 'timePassed', seconds }];
    const rule = (id: RuleId, at: number, label: string, next?: RuleId): RecipeRule => ({
      id,
      label,
      active: at === 0,
      conditions: at === 0 ? [{ kind: 'timePassed', seconds: values.first }] : waits(values.interval),
      actions: next === undefined ? wave : [...wave, { kind: 'switchOnRule', rule: next }],
    });
    const [lead, repeating] = ids;
    if (endless && lead !== undefined && !leads) return [{ ...rule(lead, 0, names.wave), repeat: true }];
    if (endless && lead !== undefined && repeating !== undefined)
      return [rule(lead, 0, names.first, repeating), { ...rule(repeating, 1, names.wave), repeat: true }];
    return ids.map((id, at) => rule(id, at, names.numbered(at + 1), ids[at + 1]));
  });
}
