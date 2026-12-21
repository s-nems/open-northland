import type { MapSeatRelation, MapSeatStance, MapsIndexPlayerSlot } from './schema/maps/listing.js';
import {
  GATED_COMPUTER_MODULES,
  type MapAiSeat,
  type MapDiplomacy,
  type MapMultiplayerSlot,
  type MapPlayerSlot,
  type MapScriptRows,
} from './schema/maps/script.js';

/** What a seat's `playeroption` row, or its absence, lets the lobby do with it. */
export interface MapSlotEligibility {
  readonly claimable: boolean;
  readonly aiAllowed: boolean;
  readonly noneAllowed: boolean;
  /** A seat a person may take and nobody takes may stand idle: always, unless its row bars it
   *  (`noIdle`) and offers the computer or sitting out instead. */
  readonly idleAllowed: boolean;
}

/** What `type` and its `playeroption` row, or its absence, let the lobby do with a seat. */
export function mapSlotEligibility(
  type: MapPlayerSlot['type'],
  row: Pick<MapMultiplayerSlot, 'allowed' | 'noIdle'> | undefined,
): MapSlotEligibility {
  const allowed = row?.allowed;
  const claimable = type !== 'none' && (allowed === undefined ? type === 'human' : allowed.includes('human'));
  const aiAllowed = allowed === undefined || allowed.includes('ai');
  const noneAllowed = allowed === undefined || allowed.includes('none');
  return {
    claimable,
    aiAllowed,
    noneAllowed,
    idleAllowed: row?.noIdle !== true || !claimable || !(aiAllowed || noneAllowed),
  };
}

/** The lobby seats a script authors: its roster rows read against the `[multiplayer]` table. */
export function mapLobbySlots(script: MapScriptRows): MapsIndexPlayerSlot[] {
  const table = script.multiplayer;
  return script.players.map((slot) => {
    const row = table?.slotOptions.find((option) => option.player === slot.player);
    const eligibility = mapSlotEligibility(slot.type, row);
    const hidden = table?.hiddenSlots.includes(slot.player) ?? false;
    return {
      ...slot,
      claimable: eligibility.claimable,
      hidden,
      aiAllowed: eligibility.aiAllowed,
      noneAllowed: eligibility.noneAllowed,
      // Nobody takes a hidden seat, so it plays as authored and never reads `noIdle`.
      ...(eligibility.idleAllowed || hidden ? {} : { noIdle: true as const }),
      hasComputerControl: mapAllowsComputerControl(script.ai?.find((row) => row.player === slot.player)),
    };
  });
}

/**
 * The roster's start relations that are not neutral, each pair once with its lower slot first. A pair
 * the `diplomacy` rows leave unset starts neutral, as the world builder fills it. Allied means both
 * directions `friend`, the rule victory and shared vision read; enemy means either direction `enemy`,
 * the rule a fight reads.
 */
export function mapSeatRelations(script: MapScriptRows): MapSeatRelation[] {
  const rows = new Map(script.diplomacy.map((row) => [`${row.from}:${row.to}`, row.state]));
  const state = (from: number, to: number): MapDiplomacy['state'] => rows.get(`${from}:${to}`) ?? 'neutral';
  const seats = [...new Set(script.players.map((slot) => slot.player))].sort((x, y) => x - y);
  const relations: MapSeatRelation[] = [];
  for (const [index, a] of seats.entries()) {
    for (const b of seats.slice(index + 1)) {
      const stance = pairStance(state(a, b), state(b, a));
      if (stance !== 'neutral') relations.push({ a, b, stance });
    }
  }
  return relations;
}

function pairStance(there: MapDiplomacy['state'], back: MapDiplomacy['state']): MapSeatStance {
  if (there === 'enemy' || back === 'enemy') return 'enemy';
  return there === 'friend' && back === 'friend' ? 'ally' : 'neutral';
}

/** Whether the authored switches permit any autonomous computer-player capability: a switch no module
 *  runs under permits none. */
export function mapAllowsComputerControl(row: MapAiSeat | undefined): boolean {
  if (row === undefined) return true;
  if (row.allDisabled || row.computerDisabled) return false;
  return !GATED_COMPUTER_MODULES.every((id) => row.disabledComputerModules.includes(id));
}
