// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import { testSoundPlayer } from '../../support/game-sounds.js';
import { click, NO_UPLOADS, openTextsStage, stubTextsLayout, tabNamed } from '../../support/texts-stage.js';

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
  // jsdom lacks the popover API the dropdown opens with.
  const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
  proto.showPopover = () => {};
  proto.hidePopover = () => {};
  onTestFinished(() => {
    delete proto.showPopover;
    delete proto.hidePopover;
  });
  const opened = await openTextsStage(documents, NO_UPLOADS, testSoundPlayer(), maps);
  click(tabNamed('Mapa'));
  return opened;
}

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

describe('the mode on „Mapa”', () => {
  it('shows the map this one is a mode of, with the mode’s name and line in its languages', async () => {
    await openMap();
    expect(modeButton()?.textContent).toContain('Dolina');
    expect(modeTexts()?.hidden).toBe(false);
    const fields = [...(modeTexts()?.querySelectorAll<HTMLInputElement>('input, textarea') ?? [])];
    expect(fields.map((field) => field.value)).toContain('Szybka gra');
    expect(fields.map((field) => field.value)).toContain('Bez mgły.');
  });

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

  it('says so while the game lists no other map, the choice unavailable', async () => {
    const { words } = await openMap(false, []);
    expect(document.querySelector('.editor-texts__modesection')?.textContent).toContain(
      words.texts.map.mode.noMaps,
    );
    expect(modeButton()?.disabled).toBe(true);
  });
});
