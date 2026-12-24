import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { formatMessage } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { node } from '../../dom.js';
import { metaLine, paintMapThumb } from '../../map-select/card.js';
import { button } from './controls.js';
import { roomMapTitle } from './model.js';
import type { NetworkRoomDeps } from './types.js';

/** The map the room plays, beside the players: the host changes it here, a guest reads who may. */
export function roomMapCard(deps: NetworkRoomDeps) {
  const { client, copy } = deps;
  const root = node('section', 'network-room__card network-room__map');
  const row = node('div', 'network-room__map-row');
  const thumb = node('div', 'main-menu__map-thumb');
  const text = node('div', 'network-room__map-text');
  const name = node('strong');
  const meta = node('p', 'network-room__muted');
  text.append(name, meta);
  row.append(thumb, text);
  const change = button(copy.changeMap, deps.onChangeMap);
  const hint = node('p', 'network-room__muted');
  root.append(node('h3', '', copy.map), row, change, hint);
  /** The map drawn, so a room view that keeps it loads no picture again. */
  let drawn: MapSelectItem | null = null;
  thumb.hidden = true;
  return {
    root,
    focus: () => change.focus(),
    update(room: RoomView, interactive: boolean, changing: boolean): void {
      const item = deps.mapPreview?.(room.settings.world) ?? null;
      if (item !== drawn) {
        drawn = item;
        thumb.hidden = item === null;
        if (item !== null) paintMapThumb(thumb, item);
      }
      name.textContent = roomMapTitle(deps.worldTitle(room.settings.world), room.settings.mapVersion);
      meta.textContent = [
        ...(room.settings.initialSave === undefined ? [] : [copy.savedGame]),
        ...(item === null ? [] : [metaLine(item)]),
      ].join(' · ');
      const host = room.creator === client.nick;
      change.hidden = !host || room.state !== 'lobby';
      change.disabled = !interactive || changing;
      change.textContent = changing ? copy.changingMap : copy.changeMap;
      change.setAttribute('aria-busy', String(changing));
      hint.hidden = room.state !== 'lobby';
      hint.textContent = host ? copy.changeMapHint : formatMessage(copy.hostPicksMap, { nick: room.creator });
    },
  };
}
