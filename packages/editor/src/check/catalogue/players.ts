import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { MapModel, MapScopeModel } from '../../model/index.js';
import type { BuildingHouse } from '../../objects/building-house.js';
import { seatControl } from '../../players/control.js';
import { offersOf } from '../../players/offers.js';
import type { MonsterTest } from '../../players/peoples.js';
import { headquartersOf } from '../../players/start-units.js';
import { type HeadquartersTest, seatHoldings } from '../../players/starts.js';
import type { ScriptIndex } from '../../rules/script/used-by.js';
import type { Check, Finding } from '../checker.js';
import type { EditorCheckId } from '../ids.js';
import { finding, scopeSubject, scopesOf } from './finding.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The controls under which the computer plays a seat: the engine's player, with or without a plan. */
const COMPUTER_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);
/** The controls under which a person may take a seat. */
const PERSON_CONTROLS: ReadonlySet<string> = new Set(['human', 'room']);

type SeatCheck = Extract<EditorCheckId, `players.${string}`>;

/**
 * The steps of a map without a player, which stand in for the game's Playable refusals: add players,
 * place their starts. A sub-map without a player is a step of its own: the game's stages read no
 * sub-map's players, so it neither blocks play nor stands in for them.
 */
export const firstSteps: Check<MapModel> = {
  ids: ['players.addPlayers', 'players.placeStarts', 'players.subMapWithoutPlayers'],
  run(model) {
    return scopesOf(model).flatMap(({ subMap, script }) => {
      if (script.seats.length > 0) return [];
      const subject = scopeSubject(subMap, { kind: 'map' });
      const step = (check: 'players.addPlayers' | 'players.placeStarts' | 'players.subMapWithoutPlayers') =>
        finding(model, check, subject, { key: check }, { kind: 'players' });
      return subMap === null
        ? [step('players.addPlayers'), step('players.placeStarts')]
        : [step('players.subMapWithoutPlayers')];
    });
  },
};

/**
 * What a seat of the main map or a sub-map holds against who plays it: a computer's seat with no unit that no
 * rule the game plays names, so nothing gives it one, a seat a person may take on a skirmish's main map with
 * units but no headquarters, a closed seat with units or named by the rules the game plays, and trade offers
 * at the buildings of a seat no computer runs. The first two fold into one row each, a link to every seat.
 */
export function seatChecks(
  indexOf: (scope: MapScopeModel) => ScriptIndex,
  isHeadquarters: HeadquartersTest,
): Check<MapModel> {
  return {
    ids: [
      'players.computerWithoutUnit',
      'players.noHeadquarters',
      'players.closedWithUnits',
      'players.closedNamedByRules',
      'players.offerAtNoComputer',
    ],
    run(model) {
      return scopesOf(model).flatMap((scope) => seatFindings(model, scope, indexOf(scope), isHeadquarters));
    },
  };
}

/** What {@link seatChecks} finds in the seats of `scope`. */
function seatFindings(
  model: MapModel,
  scope: MapScopeModel,
  rules: ScriptIndex,
  isHeadquarters: HeadquartersTest,
): Finding[] {
  const { script, subMap } = scope;
  const holdings = seatHoldings(script.units);
  // A sub-map plays in single-player only, so only a skirmish's main map wants a headquarters.
  const skirmish = model.editor.kind === 'skirmish' && subMap === null;
  const findings: Finding[] = [];
  const add = (check: SeatCheck, entry: SeatEntry, params: Readonly<Record<string, number>> | null) =>
    findings.push(
      finding(
        model,
        check,
        scopeSubject(subMap, { kind: 'seat', seat: entry.seat }),
        { key: check, params: params === null ? {} : { seat: entry.seat, ...params } },
        { kind: 'seat', seat: entry.seat },
      ),
    );
  const namingRules = (seat: Seat): number =>
    new Set(rules.usesOf(seat).flatMap((use) => (use.where === 'line' && !use.skipped ? [use.rule] : [])))
      .size;
  for (const entry of script.seats) {
    const control = seatControl(script, entry);
    const units = holdings.get(entry.seat)?.units ?? 0;
    if (COMPUTER_CONTROLS.has(control) && units === 0 && namingRules(entry.seat) === 0)
      add('players.computerWithoutUnit', entry, null);
    if (
      skirmish &&
      PERSON_CONTROLS.has(control) &&
      units > 0 &&
      headquartersOf(script.units, entry.seat, isHeadquarters) === undefined
    )
      add('players.noHeadquarters', entry, null);
    if (control === 'closed') {
      if (units > 0) add('players.closedWithUnits', entry, { units });
      const naming = namingRules(entry.seat);
      if (naming > 0) add('players.closedNamedByRules', entry, { rules: naming });
    }
    const sells = offersOf(script, entry.seat).length > 0;
    if (sells && !COMPUTER_CONTROLS.has(control) && control !== 'closed')
      add('players.offerAtNoComputer', entry, {});
  }
  return findings;
}

/**
 * The traps of a plan's soldier tasks, a row per task. A defence that takes at least one soldier and
 * sets no cap gets nobody: the game shares the free soldiers only to a defence with a cap or without a
 * least. A task whose least is past its most gets nobody either: the game caps its share at the most,
 * then refuses a share below the least.
 */
export const planTraps: Check<MapModel> = {
  ids: ['players.defendWithoutCap', 'players.bandLeastPastMost'],
  run(model) {
    return scopesOf(model).flatMap(({ subMap, script }) =>
      script.computer.flatMap((plan) =>
        plan.tasks.flatMap((task, at) => {
          if (!('soldiers' in task)) return [];
          const { min, max } = task.soldiers;
          const trap = (id: 'players.defendWithoutCap' | 'players.bandLeastPastMost', params: object) =>
            finding(
              model,
              id,
              scopeSubject(subMap, { kind: 'seat', seat: plan.seat }),
              { key: id, params: { seat: plan.seat, task: at + 1, min, ...params } },
              { kind: 'plan', seat: plan.seat, path: ['tasks', at, 'soldiers', 'max'] },
            );
          // Attacks on one area pool their bounds, so one of them alone says nothing.
          const pooled =
            task.kind === 'attack' &&
            plan.tasks.some((other) => other !== task && other.kind === 'attack' && other.area === task.area);
          if (max !== undefined && min > max && !pooled) return [trap('players.bandLeastPastMost', { max })];
          return task.kind === 'defend' && min > 0 && max === undefined
            ? [trap('players.defendWithoutCap', {})]
            : [];
        }),
      ),
    );
  },
};

/**
 * The buildings of a seat whose building set is another people's than the seat's, one row per seat with
 * their count. The game stands, draws and staffs such a building as its own people's, but its owner
 * raises it a level only where the professions' progression opens that people's buildings to it, which
 * it does not by default. A set every nation shares, as the walls and the wonders, is no people's, so its
 * buildings never count. A monster people has no buildings of its own and raises none, so its seat is
 * left out.
 */
export function foreignBuildings(
  houseNation: (house: BuildingHouse) => string | undefined,
  isMonster: MonsterTest,
): Check<MapModel> {
  return {
    ids: ['players.foreignBuildings'],
    run(model) {
      return scopesOf(model).flatMap(({ subMap, script }) => {
        const tribes = new Map(
          script.seats.flatMap((entry) =>
            isMonster(entry.tribe) ? [] : [[entry.seat, entry.tribe] as const],
          ),
        );
        const foreign = new Map<Seat, number>();
        for (const unit of script.units) {
          if (unit.kind !== 'building') continue;
          const own = tribes.get(unit.seat);
          const nation = houseNation(unit);
          if (own !== undefined && nation !== undefined && nation !== own)
            foreign.set(unit.seat, (foreign.get(unit.seat) ?? 0) + 1);
        }
        return [...foreign].map(([seat, buildings]) =>
          finding(
            model,
            'players.foreignBuildings',
            scopeSubject(subMap, { kind: 'seat', seat }),
            { key: 'players.foreignBuildings', params: { seat, buildings } },
            { kind: 'seat', seat },
          ),
        );
      });
    },
  };
}
