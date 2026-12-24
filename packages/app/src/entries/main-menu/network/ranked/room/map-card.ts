import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES, type RankedMapChoice, type RoomView } from '@open-northland/net-protocol';
import { node } from '../../../dom.js';
import { paintMapThumb } from '../../../map-select/card.js';
import { isolated } from '../../../ranked/format.js';
import { aboutMaps, mapChoiceControl } from '../map-choice.js';
import type { PoolMaps } from './map-tiles.js';

interface RankedMapCardDeps {
  readonly nick: string;
  readonly maps: PoolMaps;
  readonly peaceMinutes: (mapId: string | null) => number | undefined;
  readonly onChoice: (choice: RankedMapChoice) => void;
}

/** How the room gets its map, which its creator may change, and what every ranked game is played by. */
export function rankedMapCard({ nick, maps, peaceMinutes, onChoice }: RankedMapCardDeps) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-room__map');
  const thumb = node('div', 'main-menu__map-thumb');
  const name = node('strong');
  const hint = node('p', 'network-room__muted');
  const choice = mapChoiceControl(maps.title, onChoice);
  const text = node('div', 'network-room__map-text');
  text.append(name, choice.root, hint);
  const row = node('div', 'network-room__map-row');
  row.append(thumb, text);
  const rules = node('p', 'network-room__muted network-ranked__rules');
  root.append(node('h3', '', messages().networkRoom.map), row, rules);
  let drawn: string | null = null;
  return {
    root,
    update(room: RoomView, connected: boolean): void {
      const { ranked, settings } = room;
      if (ranked === undefined) return;
      const { mapId } = ranked;
      if (mapId !== drawn) {
        drawn = mapId;
        const item = mapId === null ? null : maps.item(mapId);
        thumb.hidden = item === null;
        if (item !== null) paintMapThumb(thumb, item);
      }
      thumb.hidden = mapId === null || maps.item(mapId) === null;
      name.textContent = mapId === null ? copy.randomMap : maps.title(mapId);
      const host = room.creator === nick;
      hint.textContent =
        ranked.choice.kind === 'random'
          ? aboutMaps(copy.room.vetoesFollow, ranked.vetoes)
          : host
            ? ''
            : formatMessage(copy.room.mapByHost, { nick: isolated(ranked.players[0]?.name ?? room.creator) });
      hint.hidden = hint.textContent === '';
      // The creator's own control names the map already.
      choice.root.hidden = !host;
      name.hidden = host;
      choice.update(ranked.mapPool, ranked.choice, !connected);
      const minutes = peaceMinutes(mapId);
      rules.hidden = minutes === undefined;
      if (minutes !== undefined)
        rules.textContent = formatMessage(copy.room.rules, {
          speed: settings.speed,
          minutes,
          pauses: RANKED_PAUSES,
        });
    },
  };
}
