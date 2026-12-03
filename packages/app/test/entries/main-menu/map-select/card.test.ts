// @vitest-environment jsdom
import {
  type Language,
  MAP_TEXT_LANGUAGES,
  MAP_TYPE,
  type MapsIndexEntry,
  type MapsIndexPlayerSlot,
} from '@open-northland/data';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createMapDetailsCard,
  creditLabel,
  metaLine,
  modeTagLabel,
  narrationLabel,
  narratorBadge,
  versionLabel,
} from '../../../../src/entries/main-menu/map-select/card.js';
import { mapItem, sceneItem } from '../../../../src/entries/main-menu/map-select/model.js';
import { LOCALE_CODES, messages, setActiveLocale } from '../../../../src/i18n/index.js';
import { TINY_FINGERPRINT } from '../../../support/catalog-maps.js';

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

  it('names every narrated language, also when the interface language is not among them', () => {
    const all = mapItem(entry(['pol', 'eng', 'ger', 'rus']));
    expect(narrationLabel(all)).toBe('Odprawa z narratorem: polski, angielski, niemiecki, rosyjski');
    setActiveLocale('eng');
    expect(narrationLabel(mapItem(entry(['pol'])))).toBe('Narrated briefing: Polish');
  });

  it('shows the narration line on the details card only for a narrated map', () => {
    const card = createMapDetailsCard();
    const line = (): HTMLElement | null => card.root.querySelector('.main-menu__map-narration');
    card.show(mapItem(entry(['pol'])));
    expect(line()?.hidden).toBe(false);
    expect(line()?.textContent).toBe('Odprawa z narratorem: polski');
    card.show(mapItem(entry()));
    expect(line()?.hidden).toBe(true);
  });

  it('has the line and a name for every map text language in every catalog', () => {
    for (const locale of LOCALE_CODES) {
      const select = messages(locale).mainMenu.mapSelect;
      expect(select.narrated).toContain('{languages}');
      for (const lang of MAP_TEXT_LANGUAGES) expect(select.narratedLanguageNames[lang]).not.toBe('');
    }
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

  it('has no language menu for a map without a description, or a card without translation', () => {
    const card = createMapDetailsCard({ text: ({ text }) => text, language });
    card.show(mapItem(entry()));
    expect(card.root.querySelector<HTMLElement>('.main-menu__map-translate')?.hidden).toBe(true);
    expect(createMapDetailsCard().root.querySelector('.main-menu__map-translate')).toBeNull();
  });

  it('keeps the menu for a map with seats, on a card that shows no description', () => {
    // The lobby's card: the menu there sets what the mission book reads in.
    const card = createMapDetailsCard({ language });
    const seat: MapsIndexPlayerSlot = {
      player: 0,
      type: 'human',
      tribeId: 1,
      colorId: 0,
      claimable: true,
      hidden: false,
      aiAllowed: true,
      noneAllowed: true,
      hasComputerControl: true,
    };
    card.show(mapItem({ ...entry(), description: { pol: 'Opis misji' }, players: [seat] }));
    expect(card.root.querySelector('.main-menu__map-desc')?.textContent).toBe('Opis misji');
    card.show(mapItem({ ...entry(), players: [seat] }));
    expect(card.root.querySelector<HTMLElement>('.main-menu__map-translate')?.hidden).toBe(false);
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

describe('credit and game type lines', () => {
  it('credits the original game before an author, and nothing for a map that names neither', () => {
    const { mapSelect } = messages().mainMenu;
    const fromPack = { ...entry(), provenance: { kind: 'mod', folder: 'maps/community/x' } } as const;
    expect(creditLabel(mapItem({ ...fromPack, game: 'asgard', author: 'Joz' }))).toContain(
      mapSelect.originalGames.asgard,
    );
    expect(creditLabel(mapItem({ ...entry(), author: 'Joz' }))).toContain('Joz');
    expect(creditLabel(mapItem(entry()))).toBeNull();
  });

  it("lists a base map's game types led by its own, and names a mode's own", () => {
    const { lobby } = messages().mainMenu;
    const mode = mapItem({
      ...entry(),
      id: 'ragnarok',
      mode: { of: 'straznicy', name: { pol: 'Ragnarök' } },
    });
    const tag = modeTagLabel({ ...mapItem(entry()), modes: [mode] });
    expect(tag).toContain(`${lobby.mapModeOriginal}, Ragnarök`);
    expect(modeTagLabel(mode)).toContain('Ragnarök');
    expect(modeTagLabel(mapItem(entry()))).toBeNull();
  });
});

describe('version label', () => {
  it("shows the author's label after the title, with the changes made since it was given", () => {
    const { mapSelect } = messages().mainMenu;
    expect(versionLabel(mapItem({ ...entry(), version: { label: '4.0', changed: false } }))).toBe('4.0');
    expect(versionLabel(mapItem({ ...entry(), version: { label: '4.0', changed: true } }))).toBe(
      mapSelect.versionChanged.replace('{label}', '4.0'),
    );
    expect(versionLabel(mapItem(entry()))).toBeNull();
  });
});
