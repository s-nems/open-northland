import { MAX_LABEL_CHARS, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addOffer,
  NEW_OFFER,
  OFFER_LIMIT,
  offersOf,
  removeOffer,
  setOffer,
} from '../../src/players/offers.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { canonicalScript } from '../support/canonical-script.js';

type Unit = ScriptDocument['units'][number];

const building = (id: `u${number}`, seat: number, group?: `gb${number}`): Unit => ({
  id,
  kind: 'building',
  hx: 4,
  hy: 4,
  seat,
  houseType: 'warehouse',
  set: 'viking',
  ...(group === undefined ? {} : { group }),
});
const iron = { give: { good: 'iron', amount: 5 }, take: { good: 'gold', amount: 1 } };

/** Seats 0 and 1; seat 0's building u1 in no group, u2 and seat 1's u3 in the trading group gb4. */
function tradingScript(trades = [NEW_OFFER]): ScriptDocument {
  return playersScript({
    seats: [seatRow(0, 'blue'), seatRow(1, 'red')],
    groups: [
      { id: 'gb4', kind: 'buildings', label: 'Faktoria', trades },
      { id: 'ga1', kind: 'animals' },
    ],
    units: [building('u1', 0), building('u2', 0, 'gb4'), building('u3', 1, 'gb4')],
  });
}

describe('trade offers', () => {
  it("lists the groups of a seat's buildings that hold offers, shared groups for each seat", () => {
    const script = tradingScript();
    const [held] = offersOf(script, 1);
    expect(held?.group.id).toBe('gb4');
    expect(held?.buildings.map((each) => each.id)).toEqual(['u2', 'u3']);
    expect(offersOf(script, 0)).toHaveLength(1);
    expect(offersOf(removeOffer(script, 'gb4', 0), 0)).toEqual([]);
  });

  it("adds an offer to the building's group, or to a new group of its own named after it", () => {
    const shared = addOffer(tradingScript(), 'u2', iron, 'Magazyn');
    expect(shared.script.groups[0]).toMatchObject({ trades: [NEW_OFFER, iron] });
    const own = addOffer(tradingScript(), 'u1', iron, 'Magazyn');
    // The new group takes the number after the largest of the buildings groups.
    expect(own.script.groups[2]).toEqual({ id: 'gb5', kind: 'buildings', label: 'Magazyn', trades: [iron] });
    expect(own.script.units[0]).toMatchObject({ id: 'u1', group: 'gb5' });
    // A name another group has takes the next number.
    expect(addOffer(tradingScript(), 'u1', iron, 'Faktoria').script.groups[2]?.label).toBe('Faktoria (2)');
    // The number fits within the label limit.
    const long = 'F'.repeat(MAX_LABEL_CHARS);
    const script = tradingScript();
    const taken = { ...script, groups: script.groups.map((group) => ({ ...group, label: long })) };
    const twin = addOffer(taken, 'u1', iron, long).script.groups[2]?.label;
    expect(twin).toBe(`${'F'.repeat(MAX_LABEL_CHARS - ' (2)'.length)} (2)`);
    expect(canonicalScript(own.script)).toEqual(own.script);
  });

  it('refuses an offer past the limit the game registers, and a new group without an id', () => {
    const full = tradingScript(Array.from({ length: OFFER_LIMIT }, () => NEW_OFFER));
    expect(addOffer(full, 'u2', iron, 'Magazyn')).toEqual({ script: full, refused: 'full' });
    const spent = {
      ...tradingScript(),
      groups: [{ id: 'gb999999999' as const, kind: 'buildings' as const }],
    };
    expect(addOffer(spent, 'u1', iron, 'Magazyn')).toEqual({ script: spent, refused: 'noFreeId' });
  });

  it('changes and removes one offer, the group and its buildings kept', () => {
    const script = tradingScript([NEW_OFFER, iron]);
    const dearer = { ...iron, take: { good: 'gold', amount: 3 } };
    const changed = setOffer(script, 'gb4', 1, dearer);
    expect(offersOf(changed, 0)[0]?.offers).toEqual([NEW_OFFER, dearer]);
    expect(setOffer(script, 'gb4', 1, iron)).toBe(script);
    const removed = removeOffer(removeOffer(script, 'gb4', 0), 'gb4', 0);
    expect(removed.groups[0]).toEqual({ id: 'gb4', kind: 'buildings', label: 'Faktoria' });
    expect(removed.units).toEqual(script.units);
    expect(removeOffer(script, 'gb4', 5)).toBe(script);
  });
});
