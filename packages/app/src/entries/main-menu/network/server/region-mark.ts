import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { RegionPings } from './region-pings.js';

/** What `RegionPings.of` says of a relay. */
export type RegionPing = ReturnType<RegionPings['of']>;

/** Upper bounds of the green and amber reading. Approximation: chosen for the display, not measured
 *  against how a relayed game plays. */
const GOOD_PING_MS = 200;
const FAIR_PING_MS = 350;

export type PingQuality = 'good' | 'fair' | 'poor' | 'silent' | 'unknown';

export function pingQuality(ping: RegionPing): PingQuality {
  if (ping === undefined) return 'unknown';
  if (ping === null) return 'silent';
  if (ping < GOOD_PING_MS) return 'good';
  return ping < FAIR_PING_MS ? 'fair' : 'poor';
}

/** A region with the player's ping to it, in words and as bars: the same mark wherever one is told of. */
export function regionMark(name: string) {
  const copy = messages().network;
  const element = node('span', 'network-region');
  const bars = node('span', 'network-region__bars');
  bars.setAttribute('aria-hidden', 'true');
  bars.append(node('i'), node('i'), node('i'));
  const reading = node('span', 'network-region__reading');
  const latency = node('span');
  reading.append(bars, latency);
  element.append(node('span', 'network-region__name', name), reading);
  return {
    element,
    show(ping: RegionPing): void {
      element.dataset.quality = pingQuality(ping);
      const text =
        ping === undefined
          ? copy.pingMeasuring
          : ping === null
            ? copy.pingUnavailable
            : formatMessage(copy.pingMs, { ms: ping });
      if (latency.textContent !== text) latency.textContent = text;
    },
  };
}
