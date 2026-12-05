// @vitest-environment jsdom
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  type AdvancedState,
  type AdvancedText,
  advancedSettings,
} from '../../../../src/entries/main-menu/lobby-controls/advanced.js';

const TEXT: AdvancedText = {
  label: 'Advanced',
  title: 'Advanced settings',
  standard: 'Standard',
  changed: 'Changed',
  rulesGroup: 'Game rules',
  settlersGroup: 'Settlers',
  familiesGroup: 'Families',
  economyGroup: 'Economy',
  combatGroup: 'Combat',
  resourcesGroup: 'Resources',
  worldGroup: 'World',
  groupChanges: 'Changed: {count}',
  reset: 'Restore defaults',
  done: 'Done',
  close: 'Close',
  hostOnly: 'Only the room creator changes these settings.',
  more: 'and {count} more',
};

const STANDARD: AdvancedState = { changes: [], groupChanges: [], frozen: false, why: '', resettable: false };

function button(label: string): HTMLButtonElement {
  const field = document.createElement('button');
  field.textContent = label;
  return field;
}

function mount(layout: 'tabs' | 'column', withReset = false) {
  // jsdom lays nothing out; as a browser does, a hidden element and a closed list's rows draw no box.
  const proto = Element.prototype;
  const original = proto.getClientRects;
  proto.getClientRects = function (this: Element) {
    const drawn = this.closest('[hidden], [popover]') === null;
    return (drawn ? [new DOMRect()] : []) as unknown as DOMRectList;
  };
  // Nor does it implement popovers; a hidden list draws nothing either way.
  const popovers = HTMLElement.prototype as Partial<Pick<HTMLElement, 'hidePopover'>>;
  popovers.hidePopover = () => {};
  onTestFinished(() => {
    proto.getClientRects = original;
    delete popovers.hidePopover;
  });
  // A dropdown field with its choice list open, laid out as the dropdown does.
  const rule = button('rule');
  const list = document.createElement('div');
  list.setAttribute('popover', '');
  const option = button('option');
  list.append(option);
  const field = document.createElement('div');
  field.append(rule, list);
  const slider = document.createElement('input');
  slider.type = 'range';
  const limit = document.createElement('input');
  limit.type = 'number';
  const greyed = button('greyed');
  const inert = document.createElement('div');
  inert.setAttribute('inert', '');
  inert.append(greyed);
  const strip = button('strip');
  const toolbar = document.createElement('div');
  const preset = button('preset');
  toolbar.append(preset);
  const advanced = advancedSettings({
    text: TEXT,
    layout,
    groups: [
      { title: TEXT.settlersGroup, rows: [field, slider, inert, limit] },
      { title: TEXT.familiesGroup, rows: [] },
      { title: TEXT.economyGroup, rows: [strip] },
    ],
    ...(layout === 'tabs' ? { toolbar } : {}),
    ...(withReset ? { reset: () => undefined } : {}),
  });
  const screen = document.createElement('div');
  screen.className = 'main-menu__screen';
  screen.append(...advanced.elements);
  document.body.append(screen);
  onTestFinished(() => {
    advanced.dispose();
    screen.remove();
  });
  const [entry, summary] = advanced.elements;
  if (!(entry instanceof HTMLButtonElement)) throw new Error('the entry is a button');
  const shade = (): Element | null => screen.querySelector('.main-menu__dialog-shade');
  const labelled = (label: string): HTMLButtonElement | undefined =>
    [...(shade()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label);
  const tabs = (): HTMLButtonElement[] => [...screen.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const key = (target: Element, name: string, shiftKey = false): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }));
  };
  return { advanced, entry, summary, rule, option, slider, limit, strip, preset, shade, labelled, tabs, key };
}

describe('the advanced settings window', () => {
  it('opens on the selected tab, walks the drawn controls with Tab and closes on Escape back to the entry', () => {
    const { advanced, entry, summary, rule, option, slider, limit, preset, shade, labelled, tabs, key } =
      mount('tabs');
    advanced.update({
      ...STANDARD,
      changes: ['Storage capacity: ×3'],
      groupChanges: [1, 0, 0],
      resettable: true,
    });
    expect(entry.textContent).toContain(TEXT.changed);
    expect(entry.getAttribute('aria-describedby')).toBe(summary?.id);
    entry.click();
    const [settlers] = tabs();
    expect(document.activeElement).toBe(settlers);
    // Tab walks the toolbar, the selected tab and its pane's drawn controls, never a greyed-out rule,
    // then Done, and wraps.
    key(settlers as Element, 'Tab');
    expect(document.activeElement).toBe(rule);
    key(rule, 'Tab');
    expect(document.activeElement).toBe(slider);
    key(slider, 'Tab');
    expect(document.activeElement).toBe(limit);
    key(limit, 'Tab');
    expect(document.activeElement).toBe(labelled(TEXT.done));
    key(labelled(TEXT.done) as Element, 'Tab');
    expect(document.activeElement).toBe(preset);
    // Escape in an open list closes the list, not the window.
    key(option, 'Escape');
    expect(shade()).not.toBeNull();
    key(rule, 'Escape');
    expect(shade()).toBeNull();
    expect(document.activeElement).toBe(entry);
  });

  it('lists only groups with rules as tabs, each marking how many of its rules differ', () => {
    const { advanced, entry, tabs } = mount('tabs');
    advanced.update({ ...STANDARD, changes: ['a', 'b'], groupChanges: [0, 0, 2], resettable: true });
    entry.click();
    const [settlers, economy, rest] = tabs();
    expect(rest).toBeUndefined();
    expect(settlers?.getAttribute('aria-selected')).toBe('true');
    expect(settlers?.hasAttribute('aria-description')).toBe(false);
    expect(economy?.textContent).toBe(`${TEXT.economyGroup}2`);
    expect(economy?.getAttribute('aria-description')).toBe('Changed: 2');
    expect(economy?.tabIndex).toBe(-1);
  });

  it('moves between tabs with the arrow keys, Home and End, showing one pane', () => {
    const { advanced, entry, rule, strip, tabs, key } = mount('tabs');
    advanced.update(STANDARD);
    entry.click();
    const [settlers, economy] = tabs();
    if (settlers === undefined || economy === undefined) throw new Error('two tabs');
    const shown = (control: Element): boolean => control.closest('[hidden]') === null;
    key(settlers, 'ArrowDown');
    expect(document.activeElement).toBe(economy);
    expect(economy.getAttribute('aria-selected')).toBe('true');
    expect([shown(rule), shown(strip)]).toEqual([false, true]);
    key(economy, 'ArrowDown');
    expect(document.activeElement).toBe(settlers);
    key(settlers, 'End');
    expect(document.activeElement).toBe(economy);
    key(economy, 'Home');
    expect([shown(rule), shown(strip)]).toEqual([true, false]);
    // The panes name their tabs.
    const pane = document.getElementById(settlers.getAttribute('aria-controls') ?? '');
    expect(pane?.getAttribute('aria-labelledby')).toBe(settlers.id);
  });

  it('lists the changes one a line, counting those past its lines, or names the rules as told', () => {
    const { advanced, summary } = mount('tabs');
    const lines = (): (string | null)[] => [...(summary?.children ?? [])].map((line) => line.textContent);
    const changes = [
      'Needs rate: 150%',
      'Building cost: ×2',
      'Population limit: 300',
      'Papers: Off',
      'Ore: ×3',
    ];
    advanced.update({ ...STANDARD, changes: changes.slice(0, 4), resettable: true });
    expect(lines()).toEqual(changes.slice(0, 4));
    advanced.update({ ...STANDARD, changes, resettable: true });
    expect(lines()).toEqual([...changes.slice(0, 3), 'and 2 more']);
    // The count names what it leaves out on hover.
    expect(summary?.querySelector<HTMLElement>('.is-count')?.dataset.tip).toBe('Papers: Off\nOre: ×3');
    advanced.update({ ...STANDARD, changes: changes.slice(0, 2), resettable: true, summary: 'Quick game' });
    expect(lines()).toEqual(['Quick game']);
  });

  it('steps on from an open list as from its closed field, never out of the window', () => {
    const { advanced, entry, option, slider, key } = mount('tabs');
    advanced.update(STANDARD);
    entry.click();
    key(option, 'Tab');
    expect(document.activeElement).toBe(slider);
  });

  it('keeps a reset beside Done in the column layout and moves the focus off it once it has nothing left', () => {
    const { advanced, entry, labelled, tabs } = mount('column', true);
    advanced.update({ ...STANDARD, changes: ['Storage capacity: ×3'], resettable: true });
    entry.click();
    expect(tabs()).toEqual([]);
    labelled(TEXT.reset)?.focus();
    advanced.update(STANDARD);
    expect(document.activeElement).toBe(labelled(TEXT.done));
  });

  it('shows a frozen window read-only with its reason and no reset', () => {
    const { advanced, entry, shade } = mount('column', true);
    advanced.update({ ...STANDARD, frozen: true, why: 'Only the room creator changes settings.' });
    entry.click();
    const box = shade();
    expect(box?.querySelector('.main-menu__advanced-note')?.textContent).toBe(
      'Only the room creator changes settings.',
    );
    const buttons = [...(box?.querySelectorAll('button') ?? [])];
    expect(buttons.find((b) => b.textContent === TEXT.reset)?.hidden).toBe(true);
    expect(buttons.some((b) => b.textContent === TEXT.close)).toBe(true);
    expect(box?.querySelector('.main-menu__advanced')?.classList.contains('is-readonly')).toBe(true);
  });

  it('leaves nothing behind when its screen is torn down while open', () => {
    const { advanced, entry, shade, key } = mount('tabs');
    advanced.update(STANDARD);
    entry.click();
    advanced.dispose();
    expect(shade()).toBeNull();
    // The listener is gone: an Escape on the page reaches the page again.
    let reached = false;
    window.addEventListener('keydown', () => (reached = true), { once: true });
    key(entry, 'Escape');
    expect(reached).toBe(true);
  });
});
