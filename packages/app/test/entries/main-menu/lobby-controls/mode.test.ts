// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { mapModePanel } from '../../../../src/entries/main-menu/lobby-controls/mode.js';
import { type MapSelectItem, mapItem } from '../../../../src/entries/main-menu/map-select/model.js';
import { messages } from '../../../../src/i18n/index.js';
import { TINY_FINGERPRINT } from '../../../support/catalog-maps.js';

function item(id: string, mode?: { name: string; detail: string; of?: string }): MapSelectItem {
  return mapItem(
    {
      id,
      name: { eng: id },
      fingerprint: TINY_FINGERPRINT,
      picture: false,
      minimap: false,
      ...(mode === undefined
        ? {}
        : {
            mode: {
              ...(mode.of === undefined ? {} : { of: mode.of }),
              name: { eng: mode.name },
              detail: { eng: mode.detail },
            },
          }),
    },
    'eng',
  );
}

const RAGNAROK = item('fortress_ragnarok', { name: 'Ragnarök', detail: 'Harder.', of: 'fortress' });
const SIEGE = item('fortress_siege', { name: 'Siege', detail: 'Longer.', of: 'fortress' });

/** The dropdown's choice labels, as its list shows them. */
function choiceLabels(row: HTMLElement): (string | null)[] {
  return [...row.querySelectorAll('[role="option"]')].map((option) => option.textContent);
}

/** Picks a choice as a player does; jsdom has no popover API, so the list's opening is a no-op. */
function pick(row: HTMLElement, label: string): void {
  row.querySelector('button')?.click();
  const option = [...row.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === label,
  );
  option?.click();
}

describe('mapModePanel', () => {
  beforeEach(() => {
    const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
  });

  it('lists the modes led by the base as the original, its tip the chosen description', () => {
    const original = messages().mainMenu.lobby.mapModeOriginal;
    const changes: (string | null)[] = [];
    const base = { ...item('fortress'), modes: [RAGNAROK, SIEGE] };
    const panel = mapModePanel(base, SIEGE, (next) => changes.push(next?.id ?? null));
    if (panel === null) throw new Error('expected a panel');
    expect(choiceLabels(panel)).toEqual([original, 'Ragnarök', 'Siege']);
    expect(panel.dataset.tip).toBe('Longer.');
    pick(panel, 'Ragnarök');
    expect(panel.dataset.tip).toBe('Harder.');
    pick(panel, original);
    expect(changes).toEqual([RAGNAROK.id, null]);
    expect(panel.dataset.tip).toBeUndefined();
  });

  it('names the base by its own rules, even beside a single mode', () => {
    const base = { ...item('island', { name: 'Military', detail: 'Last tribe wins.' }), modes: [SIEGE] };
    const panel = mapModePanel(base, null, () => undefined);
    if (panel === null) throw new Error('expected a panel');
    expect(choiceLabels(panel)).toEqual(['Military', 'Siege']);
    expect(panel.dataset.tip).toBe('Last tribe wins.');
  });

  it('offers nothing for a map without modes', () => {
    expect(mapModePanel(item('valley'), null, () => undefined)).toBeNull();
    expect(mapModePanel(item('valley', { name: 'Military', detail: 'x' }), null, () => undefined)).toBeNull();
  });
});
