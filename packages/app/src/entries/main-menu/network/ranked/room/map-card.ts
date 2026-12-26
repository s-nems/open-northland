import { segControl } from '@open-northland/client-shell/settings/controls';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RankedMapChoice, RankedRoomView } from '@open-northland/net-protocol';
import { isolated } from '../../../../../hud/ranked/words.js';
import { node } from '../../../dom.js';
import { ownChoice } from '../own-choice.js';
import { mapTiles, type PoolMaps, type Tiles } from './map-tiles.js';
import { choiceKey } from './model.js';

interface MapCardDeps {
  readonly maps: PoolMaps;
  readonly onChoice: (choice: RankedMapChoice) => void;
  /** Every map the player strikes from now on. */
  readonly onStrike: (struck: readonly string[]) => void;
}

export interface MapCardView {
  readonly ranked: RankedRoomView;
  /** The maps the player strikes. */
  readonly struck: readonly string[];
  /** The map is drawn, and which it is stays unsaid. */
  readonly drawing: boolean;
  /** The creator's name, where it is another player. */
  readonly host: string | null;
  readonly connected: boolean;
}

/** The map of the match, drawn from what the players leave or picked, on the same tiles from the room's
 *  opening to the start. */
export function mapCard({ maps, onChoice, onStrike }: MapCardDeps) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-map');
  const title = node('h3');
  title.tabIndex = -1;
  const hint = node('p', 'network-room__muted network-map__hint');
  const own = ownChoice(choiceKey);
  const strikes = ownChoice((struck: readonly string[]) => JSON.stringify([...struck].sort()));
  let last: MapCardView | null = null;
  /** The room as the relay shows it, with the creator's own choice. */
  let ranked: RankedRoomView | null = null;
  /** As shown: the relay's or the player's own of a moment ago. */
  let struck: readonly string[] = [];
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
      if (kind === 'veto') ask({ kind });
      else {
        const mapId = picked !== null && ranked.mapPool.includes(picked) ? picked : ranked.mapPool[0];
        if (mapId !== undefined) ask({ kind, mapId });
      }
    },
  );
  choice.root.setAttribute('role', 'group');
  choice.root.setAttribute('aria-label', copy.room.mapSource);
  const head = node('header', 'network-map__head');
  head.append(title, hint, choice.root);
  const tiles = mapTiles(maps, (mapId) => {
    if (ranked?.choice.kind === 'veto') strike(mapId);
    else if (ranked?.mapId !== mapId) ask({ kind: 'map', mapId });
  });
  root.append(head, tiles.root);

  return {
    root,
    focus: () => title.focus(),
    update(view: MapCardView): void {
      last = view;
      const open = view.ranked.phase === 'open';
      own.seen(view.ranked.choice, open && view.connected);
      // The room brings a strike that went down with the link again, so it stays on the tiles.
      strikes.seen(view.struck, open);
      paint();
    },
    /** `maps` went to the relay without a click here. */
    struck(maps: readonly string[]): void {
      strikes.make(maps);
      paint();
    },
    choiceRefused(): void {
      own.refused();
      paint();
    },
    strikesRefused(): void {
      strikes.refused();
      paint();
    },
  };

  function ask(choice: RankedMapChoice): void {
    own.make(choice);
    onChoice(choice);
    paint();
  }
  function strike(mapId: string): void {
    const next = struck.includes(mapId) ? struck.filter((each) => each !== mapId) : [...struck, mapId];
    strikes.make(next);
    onStrike(next);
    paint();
  }
  function paint(): void {
    if (last === null) return;
    const { ranked: told, host, connected, drawing } = last;
    const open = told.phase === 'open';
    const now = own.over(told.choice);
    ranked = open ? { ...told, choice: now, mapId: now.kind === 'map' ? now.mapId : null } : told;
    const { phase, mapId, mapPool, vetoes } = ranked;
    struck = strikes
      .over(last.struck)
      .filter((each) => mapPool.includes(each))
      .slice(0, vetoes);
    if (now.kind === 'map') picked = now.mapId;
    const said = headline(ranked, drawing, host);
    if (title.textContent !== said.title) title.textContent = said.title;
    if (hint.textContent !== said.hint) hint.textContent = said.hint;
    hint.hidden = said.hint === '';
    choice.root.hidden = !open || host !== null;
    choice.setActive(now.kind);
    for (const each of choice.root.querySelectorAll('button')) each.disabled = !connected;
    const shown: Tiles = drawing
      ? { kind: 'draw' }
      : mapId !== null
        ? { kind: 'one', mapId, pick: open && host === null && connected }
        : vetoes > 0
          ? { kind: 'strike', struck, full: struck.length >= vetoes, connected }
          : { kind: 'pool' };
    // Of a match that is over the maps nobody played are no news.
    tiles.update(phase === 'decided' ? [] : mapPool, shown, said.hint === '' ? said.title : said.hint);
  }

  function headline(
    { phase, mapId, vetoes }: RankedRoomView,
    drawing: boolean,
    host: string | null,
  ): { title: string; hint: string } {
    const plain = messages().networkRoom.map;
    const { room, draw } = copy;
    switch (phase) {
      case 'open':
        if (mapId === null)
          return {
            title: plain,
            hint:
              vetoes === 0
                ? room.noVetoes
                : formatMessage(room.strike, { count: struck.length, most: vetoes }),
          };
        return {
          title: plain,
          hint: host === null ? room.pickOne : formatMessage(room.rulesByHost, { nick: isolated(host) }),
        };
      case 'decided':
        return { title: plain, hint: '' };
      default:
        return {
          title: drawing ? draw.drawing : formatMessage(draw.drawn, { map: maps.title(mapId ?? '') }),
          hint: '',
        };
    }
  }
}
