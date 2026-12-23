// @vitest-environment jsdom

import { mapItem, sceneItem } from '@open-northland/content/map-source/listing';
import { type Language, MAP_TYPE, type MapsIndexEntry, type MapsIndexPlayerSlot } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { beforeEach, describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import {
  createMapDetailsCard,
  metaLine,
  narratorBadge,
} from '../../../../src/entries/main-menu/map-select/card.js';

function entry(narration?: readonly Language[]): MapsIndexEntry {
  return {
    id: 'straznicy',
    name: { pol: 'Strażnicy' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    ...(narration === undefined ? {} : { narration: [...narration] }),
  };
}

beforeEach(() => setActiveLocale('pol'));

describe('narrated briefing mark', () => {
  it('marks only a map whose briefing holds recordings', () => {
    expect(mapItem(entry()).narration).toEqual([]);
    expect(narratorBadge(mapItem(entry()))).toBeNull();
    expect(narratorBadge(sceneItem('scene', 'Scene', 'summary'))).toBeNull();
    const badge = narratorBadge(mapItem(entry(['pol'])));
    expect(badge?.getAttribute('role')).toBe('img');
    expect(badge?.getAttribute('aria-label')).toBe('Odprawa z narratorem: polski');
    expect(badge?.title).toBe('Odprawa z narratorem: polski');
  });
});

describe('map description translation', () => {
  const language = { enabled: () => true, choice: () => 'auto' as const, pick: () => undefined };

  it('shows the description as the translation answers it, with the language menu on the card', () => {
    const card = createMapDetailsCard({ text: ({ text }) => `translated: ${text}`, language });
    card.show(mapItem({ ...entry(), description: { pol: 'Opis misji' } }));
    expect(card.root.querySelector('.main-menu__map-desc')?.textContent).toBe('translated: Opis misji');
    expect(card.root.querySelector<HTMLElement>(':scope > .main-menu__map-translate')?.hidden).toBe(false);
  });
});

describe('meta line', () => {
  function slot(player: number, claimable: boolean, hidden = false): MapsIndexPlayerSlot {
    return {
      player,
      type: claimable ? 'human' : 'ai',
      tribeId: 1,
      colorId: player,
      claimable,
      hidden,
      aiAllowed: true,
      noneAllowed: true,
      hasComputerControl: true,
    };
  }

  it('counts only the listed seats a person may take', () => {
    const map = mapItem({
      ...entry(),
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      players: [slot(0, true), slot(1, true), slot(2, false), slot(3, false), slot(4, true, true)],
      relations: [{ a: 0, b: 1, stance: 'enemy' }],
    });
    expect(metaLine(map)).toBe('multiplayer · 2 graczy · 1 na 1');
  });
});
