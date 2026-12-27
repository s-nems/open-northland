import { identityOffers } from '@open-northland/editor/objects';
import { blankGoal, blankResult, scriptIndex } from '@open-northland/editor/rules';
import { type ActionLine, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { PEOPLE_TABLE } from '../../../editor/test/fixtures/people.js';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { ruleReading } from '../../src/reading/reading.js';
import { slotChoices } from '../../src/rule-lines/entries.js';
import { NO_CHOICES, STORED_NAMES } from '../support/rules-stage.js';

const HOUSES = [
  { slug: 'headquarters', set: 'viking', setName: 'Wikingowie', stage: 0, tribe: 'viking', name: 'Siedziba' },
  {
    slug: 'headquarters',
    set: 'frank',
    setName: 'Frankowie',
    variant: 'castle',
    stage: 0,
    stageName: 'Etap 1',
    tribe: 'frank',
    name: 'Zamek',
  },
  {
    slug: 'headquarters',
    set: 'frank',
    setName: 'Frankowie',
    variant: 'castle',
    stage: 1,
    stageName: 'Etap 2',
    tribe: 'frank',
    name: 'Zamek',
  },
  {
    slug: 'gate',
    set: 'ramparts',
    setName: 'Mury',
    stage: 0,
    tribe: undefined,
    name: 'Brama',
    mapOnly: true,
  },
].map((house) => ({ mapOnly: false, ...house }));

async function source(script = rulesScript(), names = STORED_NAMES) {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script);
  const index = scriptIndex(model.main);
  const reading = ruleReading(model, model.main, index, names, words);
  return {
    script: model.main.script,
    index,
    pages: [],
    subMaps: [],
    recordings: [],
    films: [],
    choices: { ...NO_CHOICES, houses: HOUSES },
    reading,
    words: words.rules,
  };
}

describe('the entries of a slot list', () => {
  it('offers „już zadziałała” no rule the game reads as done from the start, saying why', async () => {
    const script = rulesScript();
    const folders = script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, conditions: [] } : rule)),
    }));
    const from = await source(ScriptDocument.parse({ ...script, folders }));
    const done = slotChoices({ kind: 'rule' }, from, {
      list: 'conditions',
      line: blankGoal('ruleLastHeld'),
    });
    expect(done?.map((entry) => [entry.value, entry.refused])).toEqual([
      ['r1', undefined],
      ['r2', 'nie ma warunków: gra uzna ją za spełnioną od razu'],
      ['r3', undefined],
      ['r4', undefined],
      ['r5', undefined],
    ]);
    // Switching such a rule on is another matter: every rule is offered.
    const on = slotChoices({ kind: 'rule' }, from, { list: 'actions', line: blankResult('switchOnRule') });
    expect(on?.every((entry) => entry.refused === undefined)).toBe(true);
  });

  it('offers each sub-map of the map, one a start of would lead back refused with its reason', async () => {
    const from = {
      ...(await source()),
      subMaps: [{ id: 's1' }, { id: 's2', refused: 'prowadzi z powrotem' }],
    };
    const maps = slotChoices({ kind: 'map', separate: false, min: 0, max: 1 }, from, {
      list: 'actions',
      line: blankResult('travelToMap'),
    });
    expect(maps?.map((entry) => [entry.value, entry.refused])).toEqual([
      ['s1', undefined],
      ['s2', 'prowadzi z powrotem'],
    ]);
  });

  it("offers the looks of the seat's people and of the sets every nation shares, and every look without a seat", async () => {
    const from = await source();
    const house = (seat: number | null) =>
      slotChoices({ kind: 'house' }, from, {
        list: 'actions',
        line: { ...blankResult('spawnBuilding'), seat } as ActionLine,
      });
    const castle = { label: 'Zamek', section: 'Frankowie', value: 'headquarters' };
    const frank = (stage: number) => ({
      houseType: 'headquarters',
      set: 'frank',
      variant: 'castle',
      ...(stage > 0 ? { stage } : {}),
    });
    // Each look stands under its set's name, its variant, stage and whether only maps place it beside it.
    expect(house(2)).toEqual([
      {
        ...castle,
        detail: 'castle · Etap 1',
        with: { set: 'frank', variant: 'castle', stage: 0 },
        house: frank(0),
      },
      {
        ...castle,
        detail: 'castle · Etap 2',
        with: { set: 'frank', variant: 'castle', stage: 1 },
        house: frank(1),
      },
      {
        label: 'Brama',
        section: 'Mury',
        detail: 'tylko mapa',
        value: 'gate',
        with: { set: 'ramparts', variant: undefined, stage: 0 },
        house: { houseType: 'gate', set: 'ramparts' },
      },
    ]);
    expect(house(null)?.map((entry) => entry.section)).toEqual([
      'Wikingowie',
      'Frankowie',
      'Frankowie',
      'Mury',
    ]);
  });

  it('tells apart two forms of a people the content names alike by their sex', async () => {
    const babies = (_kind: string, name: string) => (name.startsWith('baby') ? 'Niemowlę' : name);
    const from = await source(rulesScript(), { ...STORED_NAMES, content: babies });
    const offersOf = (tribe: string) => identityOffers(PEOPLE_TABLE, STORED_NAMES.people, tribe);
    const entries = slotChoices(
      { kind: 'figure' },
      { ...from, choices: { ...from.choices, offersOf } },
      {
        list: 'actions',
        line: { kind: 'spawnPeople', seat: 0 } as ActionLine,
      },
    );
    const named = entries?.filter((entry) => entry.label === 'Niemowlę').slice(0, 2);
    expect(named?.map((entry) => entry.detail)).toEqual(['dziewczynka', 'chłopiec']);
    expect(entries?.find((entry) => entry.label === 'woman')).not.toHaveProperty('detail');
  });

  it('adds placeable monsters to the shapeshift species list only', async () => {
    const from = await source();
    const choices = {
      ...from.choices,
      species: [{ slug: 'wolves', name: 'Wolves' }],
      monsters: [{ species: 'weresnake_bear', tribe: 'weresnake', job: 'soldier_sword_long' }],
    };
    const shift = slotChoices(
      { kind: 'species', monsters: true, ownForm: true },
      { ...from, choices },
      { list: 'actions', line: blankResult('transformPeople') },
    );
    expect(shift?.map(({ value, section }) => ({ value, section }))).toEqual([
      { value: 'wolves', section: undefined },
      { value: 'weresnake_bear', section: from.words.slots.figures.monsters },
      { value: 'ownForm', section: undefined },
    ]);
    const animal = slotChoices(
      { kind: 'species' },
      { ...from, choices },
      { list: 'actions', line: blankResult('spawnAnimal') },
    );
    expect(animal?.map(({ value }) => value)).toEqual(['wolves']);
  });

  it('offers no armed soldier on a line that permits a profession, where the weapon means nothing', async () => {
    const from = await source(rulesScript());
    const offersOf = (tribe: string) => identityOffers(PEOPLE_TABLE, STORED_NAMES.people, tribe);
    const choices = { ...from, choices: { ...from.choices, offersOf } };
    const armed = (kind: string) =>
      slotChoices({ kind: 'figure' }, choices, {
        list: 'actions',
        line: { kind, seat: 0 } as ActionLine,
      })?.filter(({ value }) => typeof value === 'object' && value !== null && 'weapon' in value);
    expect(armed('spawnPeople')?.length).toBeGreaterThan(0);
    expect(armed('allowProfession')).toEqual([]);
  });
});
