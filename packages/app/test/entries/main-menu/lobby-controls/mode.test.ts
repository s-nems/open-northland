// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { mapModeControls } from '../../../../src/entries/main-menu/lobby-controls/mode.js';
import { type MapSelectItem, mapItem } from '../../../../src/entries/main-menu/map-select/model.js';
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

describe('mapModeControls', () => {
  beforeEach(() => {
    const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
  });

  it('offers one mode of an unnamed base as a switch, off by default, and reports each flip', () => {
    const changes: (string | null)[] = [];
    const [row, ...rest] = mapModeControls({ ...item('fortress'), modes: [RAGNAROK] }, null, (next) =>
      changes.push(next?.id ?? null),
    );
    expect(rest).toEqual([]);
    expect([row?.textContent, row?.title]).toEqual(['Ragnarök', 'Harder.']);
    const toggle = row?.querySelector('button');
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    toggle?.click();
    expect(toggle?.getAttribute('aria-checked')).toBe('true');
    toggle?.click();
    expect(changes).toEqual([RAGNAROK.id, null]);
  });

  it('lists several modes in a dropdown led by the base, starting on the current one', () => {
    const changes: (string | null)[] = [];
    const base = { ...item('fortress'), modes: [RAGNAROK, SIEGE] };
    const [row] = mapModeControls(base, SIEGE, (next) => changes.push(next?.id ?? null));
    if (row === undefined) throw new Error('expected a dropdown');
    expect(choiceLabels(row)).toEqual(['fortress', 'Ragnarök', 'Siege']);
    expect(row.dataset.tip).toBe('Longer.');
    pick(row, 'Ragnarök');
    pick(row, 'fortress');
    expect(changes).toEqual([RAGNAROK.id, null]);
    expect(row.dataset.tip).toBeUndefined();
  });

  it('names the base by its own rules in the dropdown, even beside a single mode', () => {
    const base = { ...item('island', { name: 'Military', detail: 'Last tribe wins.' }), modes: [SIEGE] };
    const [row] = mapModeControls(base, null, () => undefined);
    if (row === undefined) throw new Error('expected a dropdown');
    expect(choiceLabels(row)).toEqual(['Military', 'Siege']);
    expect(row.dataset.tip).toBe('Last tribe wins.');
  });

  it('shows nothing for a map without modes', () => {
    expect(mapModeControls(item('valley'), null, () => undefined)).toEqual([]);
    expect(mapModeControls(item('valley', { name: 'Military', detail: 'x' }), null, () => undefined)).toEqual(
      [],
    );
  });
});
