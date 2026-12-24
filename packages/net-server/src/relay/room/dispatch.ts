import { type ClientMessage, MAX_ENVELOPE_BYTES } from '@open-northland/net-protocol';
import type { Member, Refusal } from '../member.js';
import { fixedInRanked } from '../ranked/fixed.js';
import type { RankedReferee } from '../ranked/judge/ranked-referee.js';
import type { Room } from './room.js';

export type RoomMessage = Exclude<
  ClientMessage,
  {
    kind:
      | 'hello'
      | 'listRooms'
      | 'hallChat'
      | 'proveAccount'
      | 'createRoom'
      | 'createRankedRoom'
      | 'joinRoom'
      | 'leaveRoom'
      | 'pong';
  }
>;

const NOT_RANKED: Refusal = { code: 'notRanked' };

export function dispatchRoomMessage(room: Room, member: Member, message: RoomMessage, now: number): Refusal {
  const { ranked } = room;
  const fixed = ranked === null ? null : fixedInRanked(message);
  if (fixed !== null) return fixed;
  switch (message.kind) {
    case 'claimSeat':
      return room.claimSeat(member, message.player, now);
    case 'setSeat':
      return room.setSeat(member, message.player, message);
    case 'requestMap':
      return room.requestMap(member, now);
    case 'requestInitialSave':
      return room.requestInitialSave(member, now);
    case 'setCompatibility':
      return room.setCompatibility(member, message.compatibility, message.mapRevision);
    case 'changeMap':
      return room.changeMap(member, message.settings, message.seats);
    case 'setSettings':
      return room.setSettings(member, message.settings);
    case 'moveMember':
      return room.moveMember(member, message.nick, message.player);
    case 'banMember':
      return room.ban(member, message.nick);
    case 'setReady':
      return room.setReady(member, message.ready);
    case 'start':
      return room.start(member, now);
    case 'loaded':
      return room.markLoaded(member, message, now);
    case 'loading':
      return room.reportLoading(member, message.progress, now);
    case 'saveOrders':
      return room.saveOrders(member, message);
    case 'finish':
      return room.finish(member, message);
    case 'ack':
      return room.ack(member, message, now);
    case 'command': {
      const bytes = Buffer.byteLength(JSON.stringify(message.envelope));
      if (bytes > MAX_ENVELOPE_BYTES) return { code: 'envelopeTooLarge' };
      return room.submit(member, message.envelope, message.fromTick);
    }
    case 'responsiveness':
      return room.setResponsiveness(member, message.mode);
    case 'clock':
      return room.setClock(member, message.speed, message.paused);
    case 'kick':
      return room.kick(member, message.player, message.yes, now);
    case 'blob':
      return room.blob(member, message, now);
    case 'chat':
      return room.chat(member, message.text);
    case 'signal':
      return room.signal(member, message, now);
    case 'setNations':
      return ranked === null ? NOT_RANKED : ranked.setNations(member, message.nations);
    case 'setRankedMap':
      return ranked === null ? NOT_RANKED : ranked.setMap(member, message.choice);
    case 'veto':
      return ranked === null ? NOT_RANKED : ranked.veto(member, message.maps);
    case 'rankedSetup':
      return ranked === null ? NOT_RANKED : ranked.submitSetup(member, message.mapRevision, message);
    case 'resign':
      return ranked === null ? NOT_RANKED : ranked.resign(member);
    case 'claimWin':
      return inMatch(room, (referee) => referee.claimWin(member));
    case 'keepWaiting':
      return inMatch(room, (referee) => referee.keepWaiting(member));
    case 'rematch':
      if (ranked === null) return NOT_RANKED;
      return message.yes ? ranked.askRematch(member, message.ticket) : ranked.withdrawRematch(member);
    default:
      return assertNever(message);
  }
}

function inMatch({ ranked }: Room, deed: (referee: RankedReferee) => Refusal): Refusal {
  if (ranked === null) return NOT_RANKED;
  return ranked.referee === null ? { code: 'gameNotStarted' } : deed(ranked.referee);
}

function assertNever(value: never): never {
  throw new Error(`unreachable: ${JSON.stringify(value)}`);
}
