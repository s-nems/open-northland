import type { Refusal } from '../member.js';
import type { RoomMessage } from '../room/dispatch.js';

const FIXED: Refusal = { code: 'rankedFixed' };

/** Why a ranked room does not take `message` from anybody, before or after the start: the seats, the map,
 *  the rules, the speed and who is inside are the relay's, and a save, opened alone, shows the whole map.
 *  Null for a message it does take. */
export function fixedInRanked(message: RoomMessage): Refusal {
  switch (message.kind) {
    case 'claimSeat':
    case 'setSeat':
    case 'moveMember':
    case 'banMember':
    case 'setSettings':
    case 'changeMap':
    case 'start':
    case 'kick':
    case 'responsiveness':
    case 'saveOrders':
      return FIXED;
    case 'clock':
      return message.speed === undefined ? null : FIXED;
    case 'blob':
      return message.type === 'snapshot' ? null : FIXED;
    default:
      return null;
  }
}
