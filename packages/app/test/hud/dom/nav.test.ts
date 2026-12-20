// @vitest-environment jsdom

import { TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createHudNav } from '../../../src/hud/dom/nav.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('navigation beam', () => {
  it("an entry's tip names its current key after the label, and the label alone while unbound", () => {
    const plane = document.createElement('div');
    const nav = createHudNav(plane, 'Beam', [{ id: 'build', label: 'Build', art: '' }], () => {});
    const button = plane.querySelector('button');
    nav.setKey('build', 'B');
    expect(button?.getAttribute(TIP_ATTRIBUTE)).toBe('Build · B');
    nav.setKey('build', 'Shift + K');
    expect(button?.getAttribute(TIP_ATTRIBUTE)).toBe('Build · Shift + K');
    nav.setKey('build', null);
    expect(button?.getAttribute(TIP_ATTRIBUTE)).toBe('Build');
    nav.dispose();
  });

  it('an unavailable entry reads disabled with its reason for a tip, and a press still reaches the beam', () => {
    const plane = document.createElement('div');
    const pressed: string[] = [];
    const nav = createHudNav(plane, 'Beam', [{ id: 'build', label: 'Build', art: '' }], (id) =>
      pressed.push(id),
    );
    const button = plane.querySelector('button');
    nav.setKey('build', 'B');
    nav.setUnavailable('build', 'Defeated');
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    expect(button?.getAttribute(TIP_ATTRIBUTE)).toBe('Defeated');
    button?.click();
    expect(pressed).toEqual(['build']);
    nav.setUnavailable('build', null);
    expect(button?.getAttribute('aria-disabled')).toBe('false');
    expect(button?.getAttribute(TIP_ATTRIBUTE)).toBe('Build · B');
    nav.dispose();
  });
});
