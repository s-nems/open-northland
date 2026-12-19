import { identityOffers } from '@open-northland/editor/objects';
import { blankGoal, blankResult, scriptIndex } from '@open-northland/editor/rules';
import {
  type ActionLine,
  COUNTED_ENEMIES,
  COUNTED_OWN,
  ScriptDocument,
  THIS_SEAT,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { PEOPLE_TABLE } from '../../../editor/test/fixtures/people.js';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { ruleReading } from '../../src/reading/reading.js';
import { slotChoices } from '../../src/rule-lines/entries.js';
import { NO_CHOICES, STORED_NAMES } from '../support/rules-stage.js';

/** The characters of a rule's sentence its entry keeps. */
const SENTENCE_START = 56;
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

  it('names each rule by its number and name, its sentence beside cut to its start', async () => {
    const from = await source();
    const rules = slotChoices({ kind: 'rule' }, from, { list: 'actions', line: blankResult('switchOnRule') });
    const sentences = from.script.folders.flatMap((folder) => folder.rules).map(from.reading.sentence);
    expect(rules?.map((entry) => entry.label)).toEqual(
      from.script.folders.flatMap((folder) => folder.rules).map((rule) => from.reading.title(rule.id)),
    );
    for (const [at, entry] of (rules ?? []).entries()) {
      const sentence = sentences[at] ?? '';
      const detail = entry.detail ?? '';
      if (detail.endsWith('…')) expect(sentence.startsWith(detail.slice(0, -1))).toBe(true);
      else expect(detail).toBe(sentence);
      // The start the entry keeps, and its ellipsis.
      expect([...detail].length).toBeLessThanOrEqual(SENTENCE_START + 1);
    }
    expect(rules?.some((entry) => entry.detail?.endsWith('…'))).toBe(true);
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

  it('lists the closed chests apart from the other objects, and names what each contents type hands out', async () => {
    const from = await source();
    const landscapes = [
      { slug: 'chest wooden', name: 'chest wooden', largest: 1 },
      { slug: 'tree pine', name: 'tree pine', largest: 3 },
    ];
    const choices = { ...from.choices, landscapes, chests: ['chest wooden'] };
    const laid = { ...from, choices };
    const chest = { list: 'actions', line: blankResult('placeChest') } as const;
    expect(slotChoices({ kind: 'chest' }, laid, chest)).toEqual([
      { label: 'chest wooden', value: 'chest wooden' },
    ]);
    expect(slotChoices({ kind: 'landscape' }, laid)?.map((entry) => entry.value)).toEqual(['tree pine']);
    const contents = slotChoices({ kind: 'chestType' }, laid, chest);
    expect(contents?.find((entry) => entry.value === 'empty')).toEqual({
      label: 'nic (pusta skrzynia)',
      detail: 'empty',
      value: 'empty',
    });
    expect(contents?.find((entry) => entry.value === 'wolves')).toMatchObject({
      label: 'wolves',
      detail: 'wolves',
    });
  });

  it('adds the named form of player 20 only where the field takes it', async () => {
    const from = await source();
    const every = slotChoices({ kind: 'seat', form: 'every' }, from);
    expect(every?.at(-1)).toEqual({ label: '20 (wszyscy gracze)', value: 'every', word: true });
    expect(slotChoices({ kind: 'seat', form: null }, from)).toHaveLength(3);
  });

  it("offers a counting line the reader's own units and their enemies before this seat and the map's seats", async () => {
    const from = await source();
    const counted = slotChoices({ kind: 'seat', form: 'counted' }, { ...from, forEachSeat: true });
    const seats = slotChoices({ kind: 'seat', form: null }, from)?.map((entry) => entry.value) ?? [];
    expect(counted?.map((entry) => entry.value)).toEqual([COUNTED_OWN, COUNTED_ENEMIES, THIS_SEAT, ...seats]);
    expect(counted?.slice(0, 2).map((entry) => entry.label)).toEqual(['Swoich', 'Wrogów']);
  });

  it('tells two content entries of one name apart by their own names', async () => {
    const from = await source();
    const goods = [
      { slug: 'sword_short', name: 'Miecz' },
      { slug: 'sword_long', name: 'Miecz' },
      { slug: 'wood', name: 'Drewno' },
    ];
    const listed = slotChoices(
      { kind: 'content', content: 'good' },
      { ...from, choices: { ...from.choices, goods } },
    );
    expect(listed?.map((entry) => entry.detail)).toEqual(['sword_short', 'sword_long', undefined]);
  });

  it("lists a kind's groups by the number the script knows them by", async () => {
    const from = await source();
    const groups = [90, 6, 200].map((number) => ({ id: `gp${number}`, kind: 'people' }) as const);
    const listed = slotChoices(
      { kind: 'group', groups: ['people'], keep: false, noGroup: null, untagged: true },
      { ...from, script: { ...from.script, groups } },
    );
    expect(listed?.map((entry) => entry.value)).toEqual(['gp6', 'gp90', 'gp200', 'untaggedPeople']);
  });

  it('offers a count to take what it counts out of its groups or to leave them as they are', async () => {
    const from = await source();
    const listed = slotChoices(
      { kind: 'group', groups: ['buildings'], keep: true, noGroup: 'none', untagged: false },
      from,
    );
    expect(listed?.slice(-2)).toEqual([
      { label: 'usuń z ich grup', value: 'none', word: true },
      { label: 'tylko policz, grupy bez zmian', value: 'keep', word: true },
    ]);
  });

  it('lists the sub-maps by the names that tell them apart', async () => {
    const from = await source();
    const titles: Readonly<Record<string, string>> = { s1: 'Jaskinia (1)', s2: 'Jaskinia (2)' };
    const reading = { ...from.reading, names: { ...from.reading.names, subMap: (id: string) => titles[id] } };
    const listed = slotChoices(
      { kind: 'map', separate: false, min: 0, max: 0 },
      { ...from, reading, subMaps: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] },
    );
    expect(listed).toEqual([
      { label: 'Jaskinia (1)', value: 's1' },
      { label: 'Jaskinia (2)', value: 's2' },
      { label: 's3', value: 's3' },
    ]);
  });

  it('names a tribute by its name or what it asks, a signal by its name, the number beside it', async () => {
    const from = await source();
    expect(slotChoices({ kind: 'tribute' }, from)).toEqual([
      { label: 'Trybut bez nazwy', detail: 'nr 1', value: 'tr1' },
    ]);
    // Asked for goods, the tribute without a name is titled by them, each good once.
    const base = rulesScript();
    const asks = (good: string, amount: number) => ({
      kind: 'addTributeGoods',
      tribute: 'tr1',
      good,
      amount,
    });
    const [first, ...rest] = base.folders;
    const [rule, ...others] = first?.rules ?? [];
    if (first === undefined || rule === undefined) throw new Error('no rule');
    const actions = [...rule.actions, asks('wood', 20), asks('stone', 5), asks('wood', 9)];
    const asking = ScriptDocument.parse({
      ...base,
      folders: [{ ...first, rules: [{ ...rule, actions }, ...others] }, ...rest],
    });
    expect(slotChoices({ kind: 'tribute' }, await source(asking))?.[0]?.label).toBe('20 × wood, 5 × stone');
    expect(slotChoices({ kind: 'signal' }, from)).toEqual([{ label: 'Atak', detail: 'nr 1', value: 'sg1' }]);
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
