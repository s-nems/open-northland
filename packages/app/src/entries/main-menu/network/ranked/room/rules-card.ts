import { segControl } from '@open-northland/client-shell/settings/controls';
import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES, type RankedRules, type RoomView } from '@open-northland/net-protocol';
import { node } from '../../../dom.js';
import { paintMapThumb } from '../../../map-select/card.js';
import { isolated } from '../../../ranked/format.js';
import { aboutMaps, mapChoiceControl } from '../map-choice.js';
import type { PoolMaps } from './map-tiles.js';

interface RulesCardDeps {
  readonly nick: string;
  readonly maps: PoolMaps;
  readonly peaceMinutes: (mapId: string | null) => number | undefined;
  readonly onRules: (rules: RankedRules) => void;
}

/** The map and the speed of the match, which the room's creator decides, and what every ranked game is
 *  played by. */
export function rulesCard({ nick, maps, peaceMinutes, onRules }: RulesCardDeps) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-room__map');
  const thumb = node('div', 'main-menu__map-thumb');
  const name = node('strong');
  const hint = node('p', 'network-room__muted');
  /** As the relay has them, with what the creator changed since: the next change goes out with both. */
  let decided: RankedRules = { choice: { kind: 'veto' }, speed: 1 };
  const decide = (change: Partial<RankedRules>): void => {
    decided = { ...decided, ...change };
    onRules(decided);
  };
  const choice = mapChoiceControl(maps.title, (next) => decide({ choice: next }));
  const text = node('div', 'network-room__map-text');
  text.append(name, choice.root, hint);
  const row = node('div', 'network-room__map-row');
  row.append(thumb, text);
  const speed = speedControl((next) => decide({ speed: next }));
  const fixed = node('p', 'network-room__muted network-ranked__rules');
  const byHost = node('p', 'network-room__muted');
  root.append(node('h3', '', messages().networkRoom.map), row, speed.root, byHost, fixed);
  let drawn: string | null = null;
  return {
    root,
    update(room: RoomView, connected: boolean): void {
      const { ranked, settings } = room;
      if (ranked === undefined) return;
      const { mapId } = ranked;
      decided = { choice: ranked.choice, speed: settings.speed };
      const item = mapId === null ? null : maps.item(mapId);
      if (item !== null && mapId !== drawn) {
        drawn = mapId;
        paintMapThumb(thumb, item);
      }
      thumb.hidden = item === null;
      name.textContent = mapId === null ? copy.mapVeto : maps.title(mapId);
      const host = room.creator === nick;
      hint.textContent = aboutMaps(copy.room.vetoesFollow, ranked.vetoes);
      hint.hidden = ranked.choice.kind === 'map' || ranked.vetoes === 0;
      // The creator's own control names the map already.
      choice.root.hidden = !host;
      name.hidden = host;
      choice.update(ranked.mapPool, ranked.choice, !connected);
      speed.update(ranked.speeds, settings.speed, !host || !connected);
      byHost.textContent = formatMessage(copy.room.rulesByHost, {
        nick: isolated(ranked.players[0]?.name ?? room.creator),
      });
      byHost.hidden = host;
      const minutes = peaceMinutes(mapId);
      fixed.hidden = minutes === undefined;
      if (minutes !== undefined)
        fixed.textContent = formatMessage(copy.room.rules, { minutes, pauses: RANKED_PAUSES });
    },
  };
}

/** The speeds a match may be played at, one button each, the slowest first. */
function speedControl(change: (speed: number) => void) {
  const { speed: caption } = messages().networkRanked.room;
  const root = node('div', 'network-ranked__speed');
  const title = node('span', '', caption);
  let seg = segControl<string>([], '', () => undefined);
  let listed = '';
  root.append(title, seg.root);
  return {
    root,
    update(speeds: readonly number[], active: number, disabled: boolean): void {
      const key = speeds.join();
      if (key !== listed) {
        listed = key;
        const next = segControl(
          [...speeds].sort((a, b) => a - b).map((speed) => ({ id: String(speed), label: `×${speed}` })),
          String(active),
          (id) => change(Number(id)),
        );
        next.root.setAttribute('role', 'group');
        next.root.setAttribute('aria-label', caption);
        seg.root.replaceWith(next.root);
        seg = next;
      }
      seg.setActive(String(active));
      for (const button of seg.root.querySelectorAll('button')) button.disabled = disabled;
    },
  };
}
