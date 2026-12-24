import { loadLobbyCompatibility } from '@open-northland/content/lobby-identity';
import type { RelayClientView } from '@open-northland/net-client';
import {
  type CompatibilityIssue,
  type LobbyCompatibility,
  type RoomView,
  sameCompatibility,
} from '@open-northland/net-protocol';
import { compatibilityIssueText } from '../../net/relay-reason.js';

/** Each member and file that differs, in the player's language: another release reads as its
 *  version, not as different game files. */
export function compatibilityIssuesText(issues: readonly CompatibilityIssue[]): string {
  return issues.map((issue) => compatibilityIssueText(issue)).join('; ');
}

type Client = Pick<RelayClientView, 'room' | 'nick' | 'setCompatibility'>;

export function lobbyCompatibilityReporter(
  client: Client,
  failed: (error: unknown) => void,
  load: (mapId: string) => Promise<LobbyCompatibility> = loadLobbyCompatibility,
) {
  let activeRoom: string | null = null;
  let generation = 0;
  let pending = false;
  let cached: LobbyCompatibility | null = null;
  let disposed = false;

  const report = (room: RoomView): void => {
    const member = room.members.find((member) => member.nick === client.nick);
    if (member !== undefined && cached !== null && !sameCompatibility(member.compatibility, cached)) {
      client.setCompatibility(cached, room.mapRevision);
    }
  };

  return {
    observe(room: RoomView): void {
      if (disposed || room.state !== 'lobby') return;
      if (room.settings.world.kind !== 'map') {
        failed(new Error('The lobby requires a decoded map'));
        return;
      }
      if (activeRoom !== room.id) {
        activeRoom = room.id;
        generation++;
        pending = false;
        cached = null;
      }
      if (cached !== null) {
        report(room);
        return;
      }
      if (pending) return;
      pending = true;
      const current = generation;
      void load(room.settings.world.mapId)
        .then((compatibility) => {
          if (disposed || current !== generation) return;
          cached = compatibility;
          const latest = client.room;
          if (latest?.id === room.id && latest.state === 'lobby') report(latest);
        })
        .catch((error: unknown) => {
          if (!disposed && current === generation) failed(error);
        })
        .finally(() => {
          if (current === generation) pending = false;
        });
    },
    dispose(): void {
      disposed = true;
      generation++;
    },
  };
}
