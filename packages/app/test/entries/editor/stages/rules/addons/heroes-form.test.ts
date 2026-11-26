// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { modulesScript } from '../../../../../../../editor/test/fixtures/modules.js';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import {
  click,
  control,
  input,
  notes,
  openAddons,
  shownForm,
  switchOf,
  type,
  useAddonsPage,
} from '../../../../../support/addons-tab.js';

const HEROES = 2;
const heroesOf = (opened: Awaited<ReturnType<typeof openAddons>>) => opened.model.main.script.modules.heroes;
const unset = () =>
  [...shownForm().querySelectorAll('.editor-addon__point[data-unset="true"] input')].map((node) =>
    node.getAttribute('data-key'),
  );

useAddonsPage();

describe('the heroes form', () => {
  it('switches a new hero on with his point marked to set until the author sets it', async () => {
    const opened = await openAddons({ ...rulesScript(), modules: {} }, HEROES);
    click(switchOf());
    expect(heroesOf(opened)?.placed[0]?.seat).toBe(0);
    expect(unset()).toEqual(['heroes.0.point.x', 'heroes.0.point.y']);
    type('heroes.0.point.x', '1, 2');
    expect(heroesOf(opened)?.placed[0]).toMatchObject({ x: 1, y: 2 });
    expect(unset()).toEqual([]);
  });

  it('shows the full size as 100 and stores none for it, and names the hero in his heading', async () => {
    const opened = await openAddons(modulesScript(), HEROES);
    expect(input('heroes.0.scalePct').value).toBe('120');
    type('heroes.0.scalePct', '100');
    expect(heroesOf(opened)?.placed[0]?.scalePct).toBeUndefined();
    expect(input('heroes.0.scalePct').value).toBe('100');
    type('heroes.0.name', 'Ragnar');
    expect(opened.model.main.strings.texts.t1?.pol).toBe('Ragnar');
    expect(shownForm().querySelector('[data-row="heroes.0"] h5')?.textContent).toBe('Bohater 1: Ragnar');
    expect(shownForm().querySelector('[data-row="heroes.0"] .editor-addon__hint')?.textContent).toBe(
      'Zwykła osoba ma 5000 pkt zdrowia.',
    );
  });

  it('refuses a new name once the map has no text id left, saying so beside the field', async () => {
    const opened = await openAddons(modulesScript(), HEROES);
    type('heroes.0.name', '');
    const strings = opened.model.main.strings;
    opened.model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t999999999: {} } }, [
      'texts',
    ]);
    type('heroes.0.name', 'Ragnar');
    expect(heroesOf(opened)?.placed[0]?.name).toBeUndefined();
    expect(notes()).toEqual(['Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.']);
  });

  it('hands a new hero his first field with his point marked to set', async () => {
    await openAddons(modulesScript(), HEROES);
    click(control('heroes.add'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('heroes.1.seat');
    expect(unset()).toEqual(['heroes.1.point.x', 'heroes.1.point.y']);
  });

  it('opens on an imported hero of a seat the map lacks and a trade the game lacks, and says so', async () => {
    const script = modulesScript();
    const heroes = script.modules.heroes;
    if (heroes === undefined) throw new Error('no fixture heroes');
    const hero = heroes.placed[0];
    if (hero === undefined) throw new Error('no fixture hero');
    const job = 'no_such_job';
    await openAddons(
      ScriptDocument.parse({ ...script, modules: { heroes: { placed: [{ ...hero, seat: 9, job }] } } }),
      HEROES,
    );
    expect(control<HTMLButtonElement>('heroes.0.seat').textContent).toBe('gracz 9 (nie ma na mapie)');
    expect(control<HTMLButtonElement>('heroes.0.job').textContent).toBe('no_such_job (nie ma w grze)');
    const tags = [...shownForm().querySelectorAll('[data-row="heroes.0"] .editor-addon__tag')];
    expect(tags.map((tag) => tag.textContent)).toEqual(['sword_long', 'armor_plate (nie ma w grze)']);
  });
});
