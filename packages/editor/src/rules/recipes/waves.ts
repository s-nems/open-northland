import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import {
  type GroupId,
  MAX_LONG_LIST_ENTRIES,
  type ResultLine,
  type RuleId,
  type Seat,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import {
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
/** A wave's men take no behaviour trait: they fight as the attacker's computer leads them. */
const NO_TRAITS = 0;

/** Men of one profession a wave brings, and the goods each of them is given as he comes, in order. */
export interface Troop {
  readonly job: string;
  readonly amount: number;
  readonly arming?: readonly string[];
}

/** What „Fale ataków” asks. Times are seconds of play. */
export interface AttackWaves {
  readonly attacker: Seat;
  /** The tribe the men are of; the attacker's own by default. */
  readonly tribe: string;
  readonly troops: readonly Troop[];
  /** Where each wave appears and where it marches: points. */
  readonly spawn: PlaceChoice<'point'>;
  readonly target: PlaceChoice<'point'>;
  /** The group the men of every troop without arming join, which the march sends. */
  readonly group: GroupChoice;
  readonly first: number;
  readonly interval: number;
  /** How many waves come, or `endless`. */
  readonly waves: number | 'endless';
}

/** The names the recipe writes in the author's language: its folder's, an endless wave's rule, the
 *  first of endless waves that come first at another time, the `n`-th of a set number, and the group
 *  of the armed men of trade `job`. */
export interface WaveNames {
  readonly folder: string;
  readonly wave: string;
  readonly first: string;
  readonly numbered: (n: number) => string;
  readonly armed: (job: string) => string;
}

/**
 * „Fale ataków”: each wave gives the attacker its men at the spawn point into the wave's group and sends
 * the group to the target, the corpus's 146 rules of time, create, send and re-arm. Endless waves are one
 * repeating rule „Co {interval}”, led by a rule of the first wave that switches it on where the first wave
 * comes at another time; a set number is a chain of rules, each switching on the next. Men of a troop
 * with arming join a group of their own, which the lines right after their spawn line equip, one line a
 * good, and which marches with the wave: a line equips the whole group, so men of another troop stay
 * out of it, and the troop's men of an earlier wave who still stand take the goods again.
 */
export function attackWaves(
  map: MapContent,
  subMap: SubMapId | null,
  values: AttackWaves,
  names: WaveNames,
): RecipeEdit {
  if (values.waves !== 'endless' && (values.waves < 1 || values.waves > MAX_WAVES))
    throw new RangeError(`rules: attack waves come 1 to ${MAX_WAVES} times, not ${values.waves}`);
  const men = values.troops.reduce((sum, troop) => sum + troop.amount, 0);
  if (men > MISSION_SPAWN_HUMANS)
    throw new RangeError(`rules: a wave brings at most ${MISSION_SPAWN_HUMANS} men, not ${men}`);
  if (values.interval < MIN_WAVE_SECONDS)
    throw new RangeError(`rules: waves come at most every ${MIN_WAVE_SECONDS} s, not ${values.interval}`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const spawn = writer.place(values.spawn);
    const target = writer.place(values.target);
    // The wave's group holds the men of no arming; a wave whose every troop is armed makes none.
    const unarmed = values.troops.some(({ arming = [] }) => arming.length === 0);
    const group = unarmed ? writer.group(values.group, 'people') : undefined;
    const groups = values.troops.map(({ job, arming = [] }) =>
      arming.length === 0 ? group : writer.group({ label: names.armed(job), members: [] }, 'people'),
    );
    const endless = values.waves === 'endless';
    const leads = endless && values.first !== values.interval;
    const count = endless ? (leads ? 2 : 1) : values.waves;
    const ids = writer.ruleIds(count);
    if (spawn === null || target === null || group === null || ids === null) return [];
    const marching = new Set<GroupId>();
    const wave: ResultLine[] = values.troops.flatMap(({ job, amount, arming = [] }, at): ResultLine[] => {
      const people = groups[at];
      if (people === null || people === undefined) return [];
      marching.add(people);
      return [
        {
          op: 'SetHumanX',
          player: values.attacker,
          tribe: values.tribe,
          job,
          point: spawn,
          people,
          behaviour: NO_TRAITS,
          amount,
        },
        ...arming.map((good): ResultLine => ({ op: 'EquipHumans', people, good })),
      ];
    });
    wave.push(...[...marching].map((people): ResultLine => ({ op: 'SendHuman', people, point: target })));
    const rule = (id: RuleId, first: boolean, label: string, seconds: number, next?: RuleId): RecipeRule => ({
      id,
      label,
      active: first,
      conditions: [{ op: 'TimeGone', seconds }],
      actions: next === undefined ? wave : [...wave, { op: 'ActivateMission', rule: next }],
    });
    const [lead, repeating] = ids;
    if (endless && lead !== undefined && !leads)
      return [{ ...rule(lead, true, names.wave, values.interval), repeat: true }];
    if (endless && lead !== undefined && repeating !== undefined)
      return [
        rule(lead, true, names.first, values.first, repeating),
        { ...rule(repeating, false, names.wave, values.interval), repeat: true },
      ];
    return ids.map((id, at) =>
      rule(id, at === 0, names.numbered(at + 1), at === 0 ? values.first : values.interval, ids[at + 1]),
    );
  });
}
