import { describe, expect, it } from 'vitest';
import { fanBelowOpen, fanOverlap, noticeThumb } from '../../../../src/hud/tool-panel/messages/cards.js';
import {
  type MessageSubject,
  USER_MESSAGE_TYPE,
  type UserMessageType,
} from '../../../../src/hud/tool-panel/messages/types.js';

const noBuilding = { of: (): number | undefined => undefined, unlocked: (): number | undefined => undefined };
const onMap = (): boolean => true;

function raised(type: UserMessageType, subject: MessageSubject | null, about: number | null = null) {
  return { type, subject, about };
}

function fightNote(type: UserMessageType, seats: readonly number[]) {
  const fight = {
    buildings: 1,
    walls: 0,
    settlers: 0,
    vehicles: 0,
    seats,
    wild: seats.length === 0,
    lastHitTick: 0,
  };
  return { ...raised(type, null, 4), fight };
}

describe('notice cards', () => {
  it("shows a fight's swords in its first striking seat's colour, untinted for wild beasts", () => {
    const ENEMY_SEAT = 2;
    expect(
      noticeThumb(fightNote(USER_MESSAGE_TYPE.settlementAttacked, [ENEMY_SEAT, 3]), noBuilding, onMap),
    ).toEqual({ kind: 'glyph', glyph: 'swords', dim: false, seat: ENEMY_SEAT });
    expect(noticeThumb(fightNote(USER_MESSAGE_TYPE.peopleAttacked, []), noBuilding, onMap)).toEqual({
      kind: 'glyph',
      glyph: 'swords',
      dim: false,
      seat: null,
    });
  });

  it('draws a live vehicle subject', () => {
    const vehicle = { kind: 'vehicle', entity: 9 } as const;
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.vehicleNoCarrier, vehicle), noBuilding, onMap)).toEqual({
      kind: 'vehicle',
      entity: 9,
    });
    // A vehicle carried on a ship draws nothing of its own, so its card keeps the scroll.
    expect(
      noticeThumb(raised(USER_MESSAGE_TYPE.cannotLeaveVehicle, vehicle), noBuilding, () => false),
    ).toEqual({
      kind: 'glyph',
      glyph: 'scroll',
      dim: false,
      seat: null,
    });
  });

  it('pictures a building by the look it stands as while the snapshot holds it, else the house glyph', () => {
    const building = { kind: 'building', entity: 3 } as const;
    const looks = {
      ...noBuilding,
      of: (entity: number): number | undefined => (entity === 3 ? 41 : undefined),
    };
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.houseFinished, building), looks, onMap)).toEqual({
      kind: 'building',
      look: 41,
    });
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.houseFinished, building), noBuilding, onMap)).toEqual({
      kind: 'glyph',
      glyph: 'house',
      dim: false,
      seat: null,
    });
  });

  it('pictures a full storehouse by the look it stands as', () => {
    const STOREHOUSE_LOOK = 57;
    const full = { ...raised(USER_MESSAGE_TYPE.storageFull, null, 4), buildingLook: STOREHOUSE_LOOK };
    expect(noticeThumb(full, noBuilding, onMap)).toEqual({ kind: 'building', look: STOREHOUSE_LOOK });
  });

  it("pictures the building an unlock opens, as the settler's nation raises it, in place of the settler", () => {
    const settler = { kind: 'settler', entity: 7 } as const;
    const POTTERY = 20;
    // A look number is no type id: the pottery's type id names another building's look.
    const VIKING_POTTERY_LOOK = 133;
    const looks = {
      ...noBuilding,
      unlocked: (typeId: number, of: number): number | undefined =>
        typeId === POTTERY && of === settler.entity ? VIKING_POTTERY_LOOK : undefined,
    };
    const unlock = { ...raised(USER_MESSAGE_TYPE.experienceUnlocks, settler), building: POTTERY };
    expect(noticeThumb(unlock, looks, onMap)).toEqual({ kind: 'building', look: VIKING_POTTERY_LOOK });
    // A settler no longer in the snapshot leaves no nation to read the look by.
    expect(noticeThumb(unlock, noBuilding, onMap)).toEqual({ kind: 'settler', entity: 7 });
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.experienceUnlocks, settler), noBuilding, onMap)).toEqual({
      kind: 'settler',
      entity: 7,
    });
  });

  it('dims the skull of a death without painting it in a seat colour', () => {
    // A death's `about` is the reaped settler's id, never a seat to paint the skull with.
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.humanDied, null, 41), noBuilding, onMap)).toEqual({
      kind: 'glyph',
      glyph: 'skull',
      dim: true,
      seat: null,
    });
  });

  it('names the seat a seat row is about, so its glyph takes that colour', () => {
    const SEAT = 3;
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.playerSighted, null, SEAT), noBuilding, onMap)).toEqual({
      kind: 'glyph',
      glyph: 'shield',
      dim: false,
      seat: SEAT,
    });
    expect(noticeThumb(raised(USER_MESSAGE_TYPE.playerDied, null, SEAT), noBuilding, onMap)).toEqual({
      kind: 'glyph',
      glyph: 'skull',
      dim: true,
      seat: SEAT,
    });
  });

  it('fans only when the cards do not fit, spreads the shortfall and keeps the minimum strip', () => {
    // Four 68 px cards with 7 px gaps need 300 px.
    expect(fanOverlap([68, 68, 68, 68], 300, 7, 32)).toBe(0);
    expect(fanOverlap([68], 10, 7, 32)).toBe(0);
    // 60 px short over three seams: 20 px each.
    expect(fanOverlap([68, 68, 68, 68], 240, 7, 32)).toBe(20);
    // The cap: a card may lose no more than its height minus the strip, plus the gap it no longer needs.
    expect(fanOverlap([68, 68, 68, 68], 100, 7, 32)).toBe(43);
    expect(fanOverlap([68, 40, 68], 100, 7, 32)).toBe(15);
  });

  it('keeps the cards down to an open stack where they were and fans the ones below its rows', () => {
    // Open at index 1 with no overlap above: two cards, 100 px of rows and three gaps use 213 px of 400,
    // so the two cards below (106 px with their gaps) stay apart.
    expect(fanBelowOpen([46, 46, 46, 46], 1, 100, 0, 400, 7, 27)).toBe(0);
    // 300 px leaves 87 for the 106 they need: the one seam below takes the 19 px shortfall.
    expect(fanBelowOpen([46, 46, 46, 46], 1, 100, 0, 300, 7, 27)).toBe(19);
    // Past the strip cap the cards below stop folding and the list scrolls; one card below never folds.
    expect(fanBelowOpen([46, 46, 46, 46], 1, 200, 0, 300, 7, 27)).toBe(26);
    expect(fanBelowOpen([46, 46, 46], 1, 200, 0, 100, 7, 27)).toBe(0);
  });
});
