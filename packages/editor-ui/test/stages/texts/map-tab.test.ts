// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../editor/test/fixtures/texts.js';
import { testSoundPlayer } from '../../support/game-sounds.js';
import {
  choose,
  click,
  fakeUploads,
  NO_UPLOADS,
  openTextsStage,
  settled,
  stubTextsLayout,
  tabNamed,
} from '../../support/texts-stage.js';

/** The maps the game lists: the one the fixture is a mode of, and another. */
const MAPS = [
  { id: 'dolina', title: 'Dolina' },
  { id: 'forteca', title: 'Forteca' },
];

beforeEach(stubTextsLayout);
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The texts fixture, a mode of „Dolina”, on „Mapa”; with `mode` false it is no mode. */
async function openMap(mode = true, maps = MAPS) {
  const { map } = textsFixture();
  const { mode: _, ...listing } = map.meta.listing;
  const documents = mode ? map : { ...map, meta: { ...map.meta, listing } };
  const opened = await openTextsStage(documents, NO_UPLOADS, testSoundPlayer(), maps);
  click(tabNamed('Mapa'));
  return opened;
}

describe('the music on „Mapa”', () => {
  it('hands the keyboard back to „Dodaj nagranie” once a refusal is dismissed', async () => {
    const { answers, converter } = fakeUploads();
    answers.set('szum.ogg', Promise.resolve({ kind: 'refused', refusal: { kind: 'empty' } }));
    await openTextsStage(textsFixture().map, converter, testSoundPlayer(), MAPS);
    click(tabNamed('Mapa'));
    const row = () => document.querySelector('.editor-texts__musicrow');
    choose(row()?.querySelector('input[type="file"]') ?? null, new File([], 'szum.ogg'));
    await settled();
    const dismiss = [...(row()?.querySelectorAll('button') ?? [])].find(
      (each) => each.textContent === 'Rozumiem',
    );
    expect(dismiss?.closest('[hidden]')).toBeNull();
    dismiss?.focus();
    dismiss?.click();
    expect(dismiss?.closest('[hidden]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Dodaj nagranie');
  });
});

const modeButton = () =>
  document.querySelector<HTMLButtonElement>('.editor-texts__modesection .on-res-select button');
const modeTexts = () => document.querySelector<HTMLElement>('.editor-texts__mode');
function pickMode(label: string): void {
  click(modeButton() as Element);
  const option = [...document.querySelectorAll('.editor-texts__modesection [role="option"]')].find((each) =>
    each.textContent?.startsWith(label),
  );
  if (option === undefined) throw new Error(`no mode choice ${label}`);
  click(option);
}

describe('a text field on „Mapa”', () => {
  it('leaves the Esc of an input method alone and takes the typing back on the next one', async () => {
    const { model } = await openMap();
    const author = document.querySelector<HTMLInputElement>(
      '.editor-texts__single input',
    ) as HTMLInputElement;
    const stored = author.value;
    const pressEscape = (isComposing: boolean) =>
      author.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing }),
      );
    author.value = `${stored}ab`;
    expect([pressEscape(true), author.value]).toEqual([true, `${stored}ab`]);
    expect([pressEscape(false), author.value]).toEqual([false, stored]);
    expect(model.generation).toBe(0);
  });
});

describe('the mode on „Mapa”', () => {
  it('makes the map a mode of the picked map, named as the map is titled, in one undo step', async () => {
    const { model, history } = await openMap(false);
    expect(modeTexts()?.hidden).toBe(true);
    pickMode('Forteca');
    expect(model.meta.listing.mode).toEqual({ of: 'forteca', title: { pol: 'Fiord', eng: 'Fjord' } });
    expect(history.nextUndo?.name.key).toBe('texts.steps.modeOn');
    expect(modeTexts()?.hidden).toBe(false);
    history.undo();
    expect(model.meta.listing.mode).toBeUndefined();
  });

  it('moves the mode to another map keeping its name, and makes the map one of its own again', async () => {
    const { model, history } = await openMap();
    pickMode('Forteca');
    expect(model.meta.listing.mode).toMatchObject({ of: 'forteca', title: { pol: 'Szybka gra' } });
    expect(history.nextUndo?.name.key).toBe('texts.steps.modeOf');
    pickMode('żadnej');
    expect(model.meta.listing.mode).toBeUndefined();
    expect(history.nextUndo?.name.key).toBe('texts.steps.modeOff');
    expect(modeTexts()?.hidden).toBe(true);
  });
});
