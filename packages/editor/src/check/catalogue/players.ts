import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import type { MapModel } from '../../model/index.js';
import { seatControl } from '../../players/control.js';
import { offersOf } from '../../players/offers.js';
import { headquartersOf } from '../../players/start-units.js';
import { type HeadquartersTest, seatHoldings } from '../../players/starts.js';
import type { ScriptIndex } from '../../rules/script/used-by.js';
import type { Check, Finding } from '../checker.js';
import type { EditorCheckId } from '../ids.js';
import { finding, MAP_SUBJECT, mainSubject } from './finding.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The controls under which the computer plays a seat: the engine's player, with or without a plan. */
const COMPUTER_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);
/** The controls under which a person may take a seat. */
const PERSON_CONTROLS: ReadonlySet<string> = new Set(['human', 'room']);

const seatSubject = (seat: Seat) => mainSubject({ kind: 'seat', seat });

type SeatCheck = Extract<EditorCheckId, `players.${string}`>;

/**
 * The steps of a map without a player, which stand in for the game's Playable refusals: add players,
 * place their starts.
 */
export const firstSteps: Check<MapModel> = {
  ids: ['players.addPlayers', 'players.placeStarts'],
  run(model) {
    if (model.main.script.seats.length > 0) return [];
    return [
      finding(model, 'players.addPlayers', MAP_SUBJECT, { key: 'players.addPlayers' }, { kind: 'players' }),
      finding(model, 'players.placeStarts', MAP_SUBJECT, { key: 'players.placeStarts' }, { kind: 'players' }),
    ];
  },
};

/**
 * What a seat holds against who plays it (UI.md "Sprawdzenie", "Zamknięty gracz", „Oferty handlowe”):
 * a computer's seat with no unit that no rule the game plays names, so nothing gives it one, a seat a
 * person may take on a skirmish with units but no headquarters, a closed seat with units or named by
 * the rules the game plays, and trade offers at the buildings of a seat no computer runs. The first
 * two fold into one row each, a link to every seat.
 */
export function seatChecks(rules: ScriptIndex, isHeadquarters: HeadquartersTest): Check<MapModel> {
  return {
    ids: [
      'players.computerWithoutUnit',
      'players.noHeadquarters',
      'players.closedWithUnits',
      'players.closedNamedByRules',
      'players.offerAtNoComputer',
    ],
    run(model) {
      const { script } = model.main;
      const holdings = seatHoldings(script.units);
      const skirmish = model.meta.kind === 'skirmish';
      const findings: Finding[] = [];
      const add = (check: SeatCheck, entry: SeatEntry, params: Readonly<Record<string, number>> | null) =>
        findings.push(
          finding(
            model,
            check,
            seatSubject(entry.seat),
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
    },
  };
}
