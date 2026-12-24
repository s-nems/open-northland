import {
  type LobbySettings,
  lobbySettingsOf,
  type RoomView,
  sameLobbySettings,
} from '@open-northland/net-protocol';

export type SettingsPatch = Partial<Omit<LobbySettings, 'rules' | 'kickedSeatMode'>> & {
  readonly rules?: Partial<LobbySettings['rules']>;
  readonly kickedSeatMode?: 'computer' | 'idle' | null;
};

function mergePatch(before: SettingsPatch, next: SettingsPatch): SettingsPatch {
  return {
    ...before,
    ...next,
    ...(before.rules || next.rules ? { rules: { ...before.rules, ...next.rules } } : {}),
  };
}
function applyPatch(settings: LobbySettings, patch: SettingsPatch): LobbySettings {
  const { kickedSeatMode, rules, ...rest } = patch;
  const { kickedSeatMode: previousMode, ...base } = settings;
  const mode = kickedSeatMode === undefined ? previousMode : kickedSeatMode;
  return {
    ...base,
    ...rest,
    rules: { ...settings.rules, ...rules },
    ...(mode == null ? {} : { kickedSeatMode: mode }),
  };
}
export function roomSettingsQueue(send: (settings: LobbySettings) => void) {
  let disposed = false;
  let roomId: string | null = null;
  let mapRevision = 0;
  let editable = false;
  /** A map change took the settings: an edit sent after it would put the old map's on the new one. */
  let handedOver = false;
  let base: LobbySettings | null = null;
  let flight: LobbySettings | null = null;
  let queued: SettingsPatch | null = null;
  function clear(): void {
    flight = null;
    queued = null;
  }
  function drain(): void {
    if (!editable || handedOver || base === null || flight !== null || queued === null) return;
    const next = applyPatch(base, queued);
    queued = null;
    // A no-op produces no server RoomView, so it cannot occupy the acknowledgement slot.
    if (sameLobbySettings(base, next)) return;
    flight = next;
    send(next);
  }
  return {
    update(room: RoomView, canEdit: boolean): void {
      if (disposed) return;
      const otherMap = room.id !== roomId || room.mapRevision !== mapRevision;
      if (otherMap) handedOver = false;
      if (otherMap || !canEdit || room.state !== 'lobby') clear();
      roomId = room.id;
      mapRevision = room.mapRevision;
      editable = canEdit && room.state === 'lobby';
      const settings = lobbySettingsOf(room.settings);
      base = settings;
      if (flight !== null && sameLobbySettings(settings, flight)) flight = null;
      drain();
    },
    change(patch: SettingsPatch): void {
      if (!editable) return;
      queued = mergePatch(queued ?? {}, patch);
      drain();
    },
    /** The settings with every edit made, sent or not, for a map change to carry on. Edits wait from here
     *  until the room shows the new map, which drops them, or `resume`. */
    handOver(): LobbySettings | null {
      handedOver = true;
      const latest = flight ?? base;
      return latest === null || queued === null ? latest : applyPatch(latest, queued);
    },
    /** The room keeps its map: the waiting edits go out. */
    resume(): void {
      handedOver = false;
      drain();
    },
    rejected: clear,
    dispose(): void {
      disposed = true;
      clear();
      editable = false;
      base = null;
      roomId = null;
    },
  };
}
