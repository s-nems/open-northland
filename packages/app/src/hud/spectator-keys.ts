import { isActionHotkey } from '@open-northland/ui/hotkeys';
import {
  type KeyBindings,
  SPECTATOR_ACTIONS,
  SPECTATOR_SEAT_ACTIONS,
  type SpectatorAction,
} from '@open-northland/ui/keybindings';
import { PLAYERS_SIGHT, type WatchTarget } from '@open-northland/world/game/viewer-seat';

/** The spectator key this press is, or null; the focused control keeps its own keys. */
export function spectatorKeyAction(e: KeyboardEvent, bindings: KeyBindings): SpectatorAction | null {
  return SPECTATOR_ACTIONS.find((action) => isActionHotkey(e, bindings, action)) ?? null;
}

/** What a watch key shows over `seats`, in the picker's order; undefined for a seat key past the list. */
export function watchTargetOf(action: SpectatorAction, seats: readonly number[]): WatchTarget | undefined {
  if (action === 'watchPlayersSight') return PLAYERS_SIGHT;
  if (action === 'watchRevealedMap') return null;
  return seats[SPECTATOR_SEAT_ACTIONS.indexOf(action)];
}

/** The key action that watches `target` over `seats`, or null for a seat past the keyed ones. */
export function watchActionOf(target: WatchTarget, seats: readonly number[]): SpectatorAction | null {
  if (target === PLAYERS_SIGHT) return 'watchPlayersSight';
  if (target === null) return 'watchRevealedMap';
  return SPECTATOR_SEAT_ACTIONS[seats.indexOf(target)] ?? null;
}
