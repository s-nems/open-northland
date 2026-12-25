import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { regionMark } from './server/region-mark.js';
import type { RegionPings, RelayRegion } from './server/region-pings.js';
import { regionName } from './server/regions.js';

let groups = 0;

/** The region a new room is played over: the one with the lowest ping, until the player chooses. */
export function regionChoice(pings: RegionPings) {
  const copy = messages().network;
  const group = `network-region-${++groups}`;
  const element = node('div', 'network-region-choice');
  element.setAttribute('role', 'radiogroup');
  const label = node('span', 'network-region-choice__label', copy.region);
  label.id = `${group}-label`;
  const hint = node('span', 'network-region-choice__hint', copy.regionHint);
  hint.id = `${group}-hint`;
  element.setAttribute('aria-labelledby', label.id);
  element.setAttribute('aria-describedby', hint.id);
  const head = node('div', 'network-region-choice__head');
  head.append(label, hint);
  const row = node('div', 'network-region-choice__row');
  element.append(head, row);

  /** The id of the region the player asked for. It is shown while it answers, and comes back when it does again. */
  let wanted: string | null = null;
  let held = false;
  let options: readonly Option[] = [];

  const chosen = (): RelayRegion | null => {
    const asked = pings.regions.find(({ id }) => id === wanted);
    if (asked !== undefined && typeof pings.of(asked.url) === 'number') return asked;
    return pings.fastest() ?? null;
  };
  const option = (region: RelayRegion): Option => {
    const card = node('label', 'network-region-choice__option');
    const input = node('input');
    input.type = 'radio';
    input.name = group;
    input.value = region.id;
    const mark = regionMark(regionName(region.id));
    card.append(input, mark.element);
    input.addEventListener('change', () => {
      wanted = region.id;
      paint();
    });
    return { region, card, input, mark };
  };
  function paint(): void {
    const { regions } = pings;
    if (
      regions.length !== options.length ||
      regions.some(({ id, url }, at) => options[at]?.region.id !== id || options[at]?.region.url !== url)
    ) {
      options = regions.map(option);
      row.replaceChildren(...options.map(({ card }) => card));
    }
    const now = chosen();
    for (const { region, input, mark } of options) {
      const ping = pings.of(region.url);
      mark.show(ping);
      input.checked = region.url === now?.url;
      input.disabled = held || typeof ping !== 'number';
    }
  }
  paint();
  const stop = pings.subscribe(paint);
  return {
    element,
    /** Null while no region has answered. */
    chosen,
    hold(on: boolean): void {
      held = on;
      paint();
    },
    dispose: stop,
  };
}

interface Option {
  readonly region: RelayRegion;
  readonly card: HTMLLabelElement;
  readonly input: HTMLInputElement;
  readonly mark: ReturnType<typeof regionMark>;
}
