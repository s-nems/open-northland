import { segControl } from '@open-northland/client-shell/settings/controls';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RankedMapChoice, RankedRoomView } from '@open-northland/net-protocol';
import { node } from '../../../dom.js';
import { isolated } from '../../../ranked/format.js';
import { formatPlayed } from '../../hall/model.js';
import { mapTiles, type PoolMaps, type Tiles } from './map-tiles.js';
import { aboutMaps } from './model.js';
import type { Vetoes } from './vetoes.js';

/** From here on the clock is in the colour of a warning. A design value. */
const HURRY_MS = 10_000;

interface MapCardDeps {
  readonly maps: PoolMaps;
  readonly onChoice: (choice: RankedMapChoice) => void;
  readonly onStrike: (mapId: string) => void;
}

export interface MapCardView {
  readonly ranked: RankedRoomView;
  readonly marks: Pick<Vetoes, 'struck' | 'sent' | 'full'>;
  readonly drawing: boolean;
  /** The creator's name, where it is another player. */
  readonly host: string | null;
  readonly connected: boolean;
}

/** The map of the match, by veto or as picked, on the same tiles from the room's opening to the start. */
export function mapCard({ maps, onChoice, onStrike }: MapCardDeps) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-map');
  const title = node('h3');
  title.tabIndex = -1;
  const hint = node('p', 'network-room__muted network-map__hint');
  const byHost = node('p', 'network-room__muted network-map__host');
  const clock = node('time', 'network-map__clock');
  clock.setAttribute('role', 'timer');
  clock.setAttribute('aria-label', copy.vetoes.timeLeft);
  let ranked: RankedRoomView | null = null;
  /** Nothing is left to do before the time is up. */
  let sent = false;
  /** The map last picked here, which comes back with the switch. */
  let picked: string | null = null;
  const choice = segControl<RankedMapChoice['kind']>(
    [
      { id: 'veto', label: copy.room.byVeto },
      { id: 'map', label: copy.room.picked },
    ],
    'veto',
    (kind) => {
      if (ranked === null || kind === ranked.choice.kind) return;
      if (kind === 'veto') onChoice({ kind });
      else {
        const mapId = picked !== null && ranked.mapPool.includes(picked) ? picked : ranked.mapPool[0];
        if (mapId !== undefined) onChoice({ kind, mapId });
      }
    },
  );
  choice.root.setAttribute('role', 'group');
  choice.root.setAttribute('aria-label', copy.room.mapSource);
  const head = node('header', 'network-map__head');
  head.append(title, hint, byHost, choice.root, clock);
  const tiles = mapTiles(maps, (mapId) => {
    if (ranked?.phase === 'veto') onStrike(mapId);
    else if (ranked?.mapId !== mapId) onChoice({ kind: 'map', mapId });
  });
  root.append(head, tiles.root);

  return {
    root,
    focus: () => title.focus(),
    showClock(leftMs: number): void {
      // Rounded up, so the clock reaches nought as the time does.
      clock.textContent = formatPlayed(Math.ceil(leftMs / 1000) * 1000);
      clock.classList.toggle('is-short', leftMs <= HURRY_MS && !sent);
    },
    update(view: MapCardView): void {
      const { host, connected, marks, drawing } = view;
      ranked = view.ranked;
      ({ sent } = marks);
      const { phase, mapId } = ranked;
      if (ranked.choice.kind === 'map') picked = ranked.choice.mapId;
      const open = phase === 'open';
      const said = headline(view);
      if (title.textContent !== said.title) title.textContent = said.title;
      hint.textContent = said.hint;
      hint.hidden = said.hint === '';
      choice.root.hidden = !open || host !== null;
      choice.setActive(ranked.choice.kind);
      for (const each of choice.root.querySelectorAll('button')) each.disabled = !connected;
      byHost.hidden = !open || host === null;
      if (host !== null) byHost.textContent = formatMessage(copy.room.rulesByHost, { nick: isolated(host) });
      clock.hidden = phase !== 'veto';
      const shown: Tiles =
        phase === 'veto'
          ? { kind: 'strike', struck: marks.struck, sent: marks.sent || !connected, full: marks.full }
          : mapId === null
            ? { kind: 'pool' }
            : drawing
              ? { kind: 'draw', mapId }
              : { kind: 'one', mapId, pick: open && host === null && connected };
      // Of a match that is over the maps nobody played are no news.
      tiles.update(phase === 'decided' ? [] : ranked.mapPool, shown, said.title);
    },
  };

  function headline({ ranked: room, marks, drawing, host }: MapCardView): { title: string; hint: string } {
    const plain = messages().networkRoom.map;
    const byVeto = room.vetoes === 0 ? copy.room.noVetoes : aboutMaps(copy.room.vetoesFollow, room.vetoes);
    switch (room.phase) {
      case 'open':
        if (room.mapId === null) return { title: plain, hint: byVeto };
        return { title: plain, hint: host === null ? copy.room.pickOne : copy.room.oneMap };
      case 'veto':
        return marks.sent
          ? { title: plain, hint: byVeto }
          : { title: copy.vetoes.title, hint: aboutMaps(copy.vetoes.most, room.vetoes) };
      case 'decided':
        return { title: plain, hint: '' };
      default:
        if (drawing) return { title: copy.draw.drawing, hint: '' };
        return { title: formatMessage(copy.draw.drawn, { map: maps.title(room.mapId ?? '') }), hint: '' };
    }
  }
}
