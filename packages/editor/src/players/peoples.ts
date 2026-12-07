import type { PeopleIndex, Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { type MapKind, type SeatControl, setControl, shownControl, type WrittenControl } from './control.js';
import { setTribe } from './seats.js';

/** The controls a monster people's seat may have: the game's computer player never runs such a seat, only
 *  the map's plan, and the lobby keeps its people and offers it no difficulty; or it is closed. */
export const MONSTER_CONTROLS: readonly WrittenControl[] = ['mapAi', 'closed'];

const MONSTER_HELD: ReadonlySet<SeatControl> = new Set(MONSTER_CONTROLS);

/** Whether the people of slug `tribe` is a monster people a seat may be. */
export type MonsterTest = (tribe: string) => boolean;

/** The {@link MonsterTest} of the content's `tribes`: each monster tribe is a people a seat may be. */
export function monsterTest(tribes: readonly { readonly id: string; readonly kind: string }[]): MonsterTest {
  const monsters = new Set(tribes.filter((row) => row.kind === 'monster').map((row) => row.id));
  return (tribe) => monsters.has(tribe);
}

/** A seat's change of people, and whether it handed the seat to the map's plan. */
interface PeopleChange {
  readonly script: ScriptDocument;
  readonly toPlan: boolean;
}

/** `script` with `seat` of people `tribe` as {@link setTribe} writes it by the content's `people`; a
 *  monster people's seat that another control plays goes to the map's plan, which keeps the plan the
 *  seat holds or writes a blank. */
export function setPeople(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  tribe: string,
  content: { readonly isMonster: MonsterTest; readonly people: PeopleIndex },
): PeopleChange {
  const { isMonster, people } = content;
  const next = setTribe(script, seat, tribe, people);
  const entry = next.seats.find((row) => row.seat === seat);
  if (entry === undefined || !isMonster(tribe) || MONSTER_HELD.has(shownControl(next, kind, entry)))
    return { script: next, toPlan: false };
  return { script: setControl(next, kind, seat, 'mapAi').script, toPlan: true };
}
