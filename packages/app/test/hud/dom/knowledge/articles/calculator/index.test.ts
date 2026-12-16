// @vitest-environment jsdom

import type { KnowledgeContext } from '@open-northland/world-view/knowledge/context';
import type { KnowledgeWeapon } from '@open-northland/world-view/knowledge/model';
import { describe, expect, it } from 'vitest';
import { knowledgeContent, VIKING } from '../../../../../../../content/test/support/knowledge-content.js';
import {
  createCalculator,
  selectCalculatorWeapon,
} from '../../../../../../src/hud/dom/knowledge/articles/calculator/index.js';
import { createKnowledgeBase } from '../../../../../../src/hud/knowledge/base.js';

const weapon = (id: string, bare: number): KnowledgeWeapon => ({
  typeId: 1,
  id,
  jobType: 33,
  jobName: id,
  goodType: null,
  goodName: id,
  mainType: 2,
  weight: 0,
  minRange: 1,
  maxRange: 1,
  damage: { '0': bare, '2': bare },
  clipTicks: 24,
  blows: 1,
  usable: true,
  arrowBlockPct: null,
});

const makeContext = (): KnowledgeContext =>
  ({
    base: {
      ...createKnowledgeBase(knowledgeContent()),
      weapons: new Map([
        [VIKING, [weapon('wooden_spear', 100), weapon('iron_spear', 500), weapon('hero_spear', 900)]],
      ]),
    },
    art: { goodIcon: () => undefined, motion: null },
    settlement: null,
    tribe: () => VIKING,
    go: () => undefined,
    onPageLeft: () => undefined,
    leavePage: () => undefined,
  }) as unknown as KnowledgeContext;

const mount = (context: KnowledgeContext): HTMLElement => {
  const node = createCalculator(context);
  document.body.replaceChildren(node);
  return node;
};

const tiles = (root: HTMLElement): readonly string[] =>
  [...root.querySelectorAll('.kn-calc__tile dd')].map((node) => node.textContent ?? '');

describe('calculator view', () => {
  it('survives a rebuild of the article with the same fight', () => {
    const context = makeContext();
    const first = mount(context);
    const rank = first.querySelector<HTMLElement>('[data-weapon="wooden_spear"]');
    rank?.click();
    expect(rank?.isConnected).toBe(false);
    expect(document.activeElement).toBe(first.querySelector('[data-weapon="wooden_spear"]'));
    const before = tiles(first);
    expect(tiles(mount(context))).toEqual(before);
    expect(mount(context).querySelector('[data-weapon="wooden_spear"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('preselects a weapon through the target, heroes included', () => {
    const context = makeContext();
    selectCalculatorWeapon(context, 'hero_spear');
    const root = mount(context);
    expect(root.querySelector('[data-weapon="hero_spear"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.kn-calc__weapon button')?.textContent).toContain('hero_spear');
    expect(root.querySelector('.kn-calc__matchup')?.textContent).toContain('hero_spear');
  });

  it('scales the blow by the side it lands on, and only on a person', () => {
    const root = mount(makeContext());
    const front = tiles(root)[0];
    const sides = root.querySelectorAll<HTMLButtonElement>('.kn-calc__sidebox button');
    sides[2]?.click();
    expect(tiles(root)[0]).not.toBe(front);
    const kinds = root.querySelectorAll<HTMLButtonElement>('.kn-calc__side .on-segmented')[0];
    kinds?.querySelectorAll('button')[1]?.click();
    const off = [...root.querySelectorAll('.kn-calc__sidebox button')].map((b) =>
      b.getAttribute('aria-disabled'),
    );
    expect(off).toEqual(['true', 'true', 'true']);
    expect(root.querySelector('.kn-calc__sidebox .kn-calc__note')?.textContent).not.toBe('');
  });

  it('closes experience to a hero and says why', () => {
    const context = makeContext();
    selectCalculatorWeapon(context, 'hero_spear');
    const root = mount(context);
    expect(root.querySelector<HTMLInputElement>('input[type="range"]')?.disabled).toBe(true);
  });

  it('switches to the duel and back on the same state', () => {
    const root = mount(makeContext());
    const buttons = [...root.querySelectorAll<HTMLElement>('.on-segmented button')];
    buttons[1]?.click();
    expect(root.querySelector('.kn-calc__verdict')?.textContent).not.toBe('');
    expect(root.querySelector('.kn-calc__blow')).toBeNull();
    buttons[0]?.click();
    expect(root.querySelector('.kn-calc__blow')).not.toBeNull();
  });
});
