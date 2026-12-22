import { describe, expect, it } from 'vitest';
import { noticeThumb } from '../../../../src/hud/tool-panel/messages/cards.js';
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

describe('notice cards', () => {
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
});
