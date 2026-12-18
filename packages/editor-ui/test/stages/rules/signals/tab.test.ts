// @vitest-environment jsdom

import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { SHOWN_LINES } from '../../../../src/stages/rules/things/uses.js';
import {
  addEntry,
  addThing,
  buttonNamed,
  click,
  key,
  NO_CHOICES,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const GOODS = {
  ...NO_CHOICES,
  tributeGoods: [
    { slug: 'gold', name: 'Złoto', group: false },
    { slug: 'wood', name: 'Drewno', group: false },
    { slug: 'food_simple', name: 'Żywność', group: true },
    { slug: 'cookie', name: 'Ciastko', group: false },
    { slug: 'cookie_big', name: 'Ciastko', group: false },
  ],
};

/** The fixture with the tribute named „Okup”, a second tribute „Myto” no rule names, and r5 waiting
 *  for the payment of „Okup”. */
function tributes(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    tributes: [
      { id: 'tr1', label: 'Okup' },
      { id: 'tr2', label: 'Myto' },
    ],
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) =>
        rule.id === 'r5'
          ? { ...rule, conditions: [...rule.conditions, { kind: 'tributePaid', tribute: 'tr1' }] }
          : rule,
      ),
    })),
  });
}

/** Opens the stage's tab whose words start with `name`. */
function showTab(name: string): void {
  const tab = [...document.querySelectorAll('.on-tab')].find((each) => each.textContent?.startsWith(name));
  if (tab === undefined) throw new Error(`no tab ${name}`);
  click(tab);
}

async function openTab(script: ScriptDocument = tributes(), tab = 'Trybuty') {
  const opened = await openRulesStage(script, GOODS);
  showTab(tab);
  return opened;
}
/** Opens the „Sygnały” tab on signal `name`. */
function showSignal(name: string): void {
  showTab('Sygnały');
  click(row(name));
}

const rows = () =>
  [...document.querySelectorAll('.editor-things:not([hidden]) .editor-things__row')].map((row) =>
    [...row.children].map((part) => part.textContent),
  );
const row = (name: string) => {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>('.editor-things:not([hidden]) .editor-things__row'),
  ].find((each) => each.querySelector('b')?.textContent === name);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};
const form = () => {
  const found = document.querySelector<HTMLElement>(
    '.editor-thing-detail:not([hidden]) > .editor-thing:not([hidden])',
  );
  if (found === null) throw new Error('no form shown');
  return found;
};
const nameField = () => form().querySelector<HTMLInputElement>('.editor-thing__name') as HTMLInputElement;
const deleteButton = () =>
  form().querySelector<HTMLButtonElement>('.editor-thing__head .on-button') as Element;
const slot = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[data-focus="${name}"]`) as HTMLButtonElement;
const keyed = <Node extends HTMLElement = HTMLElement>(name: string) =>
  form().querySelector<Node>(`[data-key="${name}"]`) as Node;
const links = () =>
  [...form().querySelectorAll('.editor-thing__group')].map((group) => [
    group.querySelector('h5')?.textContent,
    ...[...group.querySelectorAll('.editor-thing__link')].map((link) => link.textContent),
  ]);
const notes = () =>
  [...form().querySelectorAll<HTMLElement>('.editor-fieldnote')]
    .filter((note) => !note.hidden)
    .map((note) => note.textContent);
/** Types `text` into `field` and keeps it with Enter. */
const rename = (field: HTMLInputElement, text: string) => {
  field.value = text;
  field.dispatchEvent(new Event('input'));
  key(field, { key: 'Enter' });
};
/** Picks the entry of dropdown `name` whose label starts with `label`. */
function pick(name: string, label: string): void {
  const option = [...form().querySelectorAll(`[data-key="${name}"] ~ [role="listbox"] [role="option"]`)].find(
    (node) => node.textContent?.startsWith(label),
  );
  if (option === undefined) throw new Error(`no choice ${label} in ${name}`);
  click(option);
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Trybuty and Sygnały tabs', () => {
  it('list the tributes and the signals, each on its tab, by name, number and the rules that use them', async () => {
    await openTab();
    expect(rows()).toEqual([
      ['Okup', 'nr 1', '2 reguły'],
      ['Myto', 'nr 2', 'bez reguł'],
    ]);
    expect(row('Okup').getAttribute('aria-current')).toBe('true');
    expect(nameField().value).toBe('Okup');
    const explain = form().querySelector<HTMLElement>('.editor-thing__head .editor-explain__toggle');
    expect(explain?.dataset.tip).toContain('Gra zna ten trybut jako nr 1');
    showTab('Sygnały');
    expect(rows()).toEqual([['Atak', 'nr 1', '1 reguła']]);
    expect(nameField().value).toBe('Atak');
    expect(nameField().getAttribute('aria-label')).toBe('Nazwa sygnału');
  });

  it('adds a tribute under the next free name and the lowest free number, its name selected, as one undo step', async () => {
    const { model, history, stage } = await openTab();
    addThing('Trybut');
    expect(model.main.script.tributes.at(-1)).toEqual({ id: 'tr0', label: 'Trybut 3' });
    expect(document.activeElement).toBe(nameField());
    expect(history.nextUndo?.name.key).toBe('rules.steps.newTribute');
    history.undo();
    stage.travelled();
    expect(rows()).toHaveLength(2);
    // The tribute that went leaves the one beside it chosen.
    expect(document.activeElement).toBe(row('Myto'));
    history.redo();
    stage.travelled();
    expect([document.activeElement, nameField().value]).toEqual([nameField(), 'Trybut 3']);
  });

  it('renames a tribute in one step and refuses a name another tribute has, saying so beside the field', async () => {
    const { model, history } = await openTab();
    rename(nameField(), 'Okup dla Franków');
    expect(model.main.script.tributes[0]?.label).toBe('Okup dla Franków');
    expect(history.nextUndo?.name.key).toBe('rules.steps.tributeLabel');
    const renamed = model.main.script;
    rename(nameField(), 'Myto');
    expect([nameField().value, notes()]).toEqual(['Okup dla Franków', ['Taka nazwa już jest.']]);
    rename(nameField(), '  ');
    expect([nameField().value, notes()]).toEqual(['Okup dla Franków', ['Nazwa nie może być pusta.']]);
    rename(nameField(), 'Okup dla Franków');
    expect([model.main.script, notes()]).toEqual([renamed, []]);
  });

  it('links each line that opens, prices, awaits or withdraws the tribute to its rule', async () => {
    await openTab();
    expect(links()).toEqual([
      ['Otwierają go', '#2'],
      ['Czekają na zapłatę', '#5'],
    ]);
    expect(form().querySelector('.editor-thing__use small')?.textContent).toContain('otwórz trybut „Okup”');
    click(form().querySelector('.editor-thing__link') as Element);
    expect(ruleRow(2).getAttribute('aria-current')).toBe('true');
    expect((document.activeElement as HTMLElement).dataset.focus).toMatch(/^actions:0:/);
  });

  it('says a tribute that rules wait for but none opens never shows', async () => {
    const script = tributes();
    await openTab({
      ...script,
      folders: script.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r2'
            ? { ...rule, actions: rule.actions.filter((line) => line.kind !== 'openTribute') }
            : rule,
        ),
      })),
    });
    const warning = form().querySelector<HTMLElement>('.editor-thing__warning');
    expect(warning?.hidden).toBe(false);
    click(row('Myto'));
    expect(warning?.hidden).toBe(true);
    expect(form().textContent).toContain('Żadna reguła nie używa tego trybutu.');
  });

  it('writes the opening rule once every part is filled in, at the end of the chosen folder', async () => {
    const { model, history, toasts } = await openTab();
    click(row('Myto'));
    const add = keyed<HTMLButtonElement>('opening.add');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(form().querySelector('.editor-thing__missing')?.textContent).toBe(
      'Brakuje: od gracza, dla gracza, opis, towar.',
    );
    pick('opening.payer', 'gracz 0');
    pick('opening.receiver', 'gracz 0');
    // The payer's own seat is refused beside the field, which keeps what it held.
    expect(notes()).toEqual(['Gracz nie może płacić trybutu samemu sobie.']);
    expect(form().querySelector('.editor-thing__missing')?.textContent).toBe(
      'Brakuje: dla gracza, opis, towar.',
    );
    pick('opening.receiver', 'gracz 2');
    expect(notes()).toEqual([]);
    const text = keyed<HTMLInputElement>('opening.text');
    text.value = 'Opłata za most';
    text.dispatchEvent(new Event('input'));
    pick('opening.goods.add', 'Drewno');
    expect(document.activeElement).toBe(keyed('opening.goods.0.amount'));
    const amount = keyed<HTMLInputElement>('opening.goods.0.amount');
    amount.value = '40';
    amount.dispatchEvent(new Event('change'));
    pick('opening.folder', 'Koniec');
    expect(add.getAttribute('aria-disabled')).toBeNull();
    click(add);
    const rule = model.main.script.folders[1]?.rules.at(-1);
    expect(rule).toMatchObject({
      label: 'Otwórz trybut „Myto”',
      active: true,
      conditions: [],
      actions: [
        { kind: 'openTribute', tribute: 'tr2', from: 0, to: 2 },
        { kind: 'addTributeGoods', tribute: 'tr2', good: 'wood', amount: 40 },
      ],
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.openTribute');
    expect(toasts.at(-1)).toBe('Dodano regułę #6 „Otwórz trybut „Myto”” w folderze „Koniec”.');
    expect(document.activeElement?.textContent).toBe('#6 „Otwórz trybut „Myto””');
    // Opened once, the tribute lists its opening rule and offers no second one.
    expect(form().querySelector<HTMLElement>('.editor-thing__opening')?.hidden).toBe(true);
    history.undo();
    expect(keyed<HTMLInputElement>('opening.text').value).toBe('Opłata za most');
    expect(keyed('opening.goods.0.amount')).not.toBeNull();
  });

  it('starts a new tribute under a deleted one`s id empty, and an undone deletion brings its fields back', async () => {
    const { history } = await openTab();
    click(row('Myto'));
    const text = keyed<HTMLInputElement>('opening.text');
    text.value = 'Myto za most';
    text.dispatchEvent(new Event('input'));
    click(deleteButton());
    addThing('Trybut');
    expect(nameField().value).toBe('Trybut 2');
    expect(keyed<HTMLInputElement>('opening.text').value).toBe('');
    history.undo();
    history.undo();
    click(row('Myto'));
    expect(keyed<HTMLInputElement>('opening.text').value).toBe('Myto za most');
  });

  it('opens what an undo or redo changed: a renamed tribute, an opening rule written from its form', async () => {
    const { history, stage } = await openTab();
    rename(nameField(), 'Okup 2');
    showTab('Sygnały');
    history.undo();
    stage.travelled();
    expect([nameField().value, document.activeElement]).toEqual(['Okup', nameField()]);

    click(row('Myto'));
    pick('opening.payer', 'gracz 0');
    pick('opening.receiver', 'gracz 1');
    const text = keyed<HTMLInputElement>('opening.text');
    text.value = 'Myto';
    text.dispatchEvent(new Event('input'));
    pick('opening.goods.add', 'Złoto');
    click(keyed('opening.add'));
    history.undo();
    stage.travelled();
    expect(document.activeElement).toBe(keyed('opening.payer'));
    history.redo();
    stage.travelled();
    expect(document.activeElement?.textContent).toBe('#6 „Otwórz trybut „Myto””');
  });

  it('names a waiting seat the map lacks as such', async () => {
    const script = tributes();
    const computer = script.computer[0];
    if (computer === undefined) throw new Error('no computer');
    await openTab({ ...script, computer: [{ ...computer, seat: 7 }] });
    showSignal('Atak');
    expect(form().querySelector('.editor-thing__waits li button')?.textContent).toBe(
      'gracz 7 (nie ma na mapie), warunek nr 1',
    );
  });

  it('may ask none of a good, tells twin names apart and marks a food any food of its class pays', async () => {
    await openTab();
    click(row('Myto'));
    const options = () =>
      [...form().querySelectorAll('[data-key="opening.goods.add"] ~ [role="listbox"] [role="option"]')].map(
        (option) => option.textContent,
      );
    expect(options()).toEqual([
      'Dodaj towar',
      'Złoto',
      'Drewno',
      'Żywnośćlub inna żywność tej grupy',
      'Ciastkocookie',
      'Ciastkocookie_big',
    ]);
    pick('opening.goods.add', 'Żywność');
    expect(form().querySelector('.editor-form__table tbody td')?.textContent).toBe(
      'Żywnośćlub inna żywność tej grupy',
    );
    expect(form().querySelector('.editor-form__table th:nth-child(2)')?.textContent).toBe('Ile');
    const amount = keyed<HTMLInputElement>('opening.goods.0.amount');
    expect(amount.value).toBe('1');
    // A tribute that asks none of its goods is paid without them.
    amount.value = '0';
    amount.dispatchEvent(new Event('change'));
    expect([amount.value, notes()]).toEqual(['0', []]);
    amount.value = '-3';
    amount.dispatchEvent(new Event('change'));
    expect([amount.value, notes()]).toEqual(['0', ['Przycięto do 0.']]);
    amount.value = '5';
    amount.dispatchEvent(new Event('change'));
    expect([amount.value, notes()]).toEqual(['5', []]);
  });

  it('offers a rule that waits for a payment no rule waits for, and one that sends a signal nobody sends', async () => {
    const { model, history } = await openTab();
    expect(form().querySelector<HTMLElement>('.editor-thing__lack')?.hidden).toBe(true);
    click(row('Myto'));
    const lack = form().querySelector<HTMLElement>('.editor-thing__lack');
    expect([lack?.hidden, lack?.textContent]).toEqual([
      false,
      'Żadna reguła nie czeka na zapłatę, więc zapłata niczego nie zmieni.Dodaj regułę, która czeka na zapłatę',
    ]);
    click(buttonNamed('Dodaj regułę, która czeka na zapłatę'));
    expect(rulesOf(model).at(-1)).toMatchObject({
      label: 'Po zapłacie trybutu „Myto”',
      conditions: [{ kind: 'tributePaid', tribute: 'tr2' }],
      actions: [],
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.paidRule');
    expect(ruleRow(6).getAttribute('aria-current')).toBe('true');
    expect((document.activeElement as HTMLElement).dataset.focus).toMatch(/^conditions:0:/);

    showTab('Sygnały');
    addThing('Sygnał');
    expect(form().querySelector('.editor-thing__lack')?.textContent).toContain(
      'nada go skutek „nadaj sygnał”',
    );
    click(buttonNamed('Dodaj regułę, która go nadaje'));
    expect(rulesOf(model).at(-1)).toMatchObject({
      label: 'Nadaj sygnał „Sygnał 2”',
      actions: [{ kind: 'setSignal', signal: 'sg0', seat: null, raised: true }],
    });
  });

  it('refuses the opening rule once the rule or text ids ran out, saying so and keeping the form', async () => {
    const fill = () => {
      click(row('Myto'));
      pick('opening.payer', 'gracz 0');
      pick('opening.receiver', 'gracz 1');
      const text = keyed<HTMLInputElement>('opening.text');
      text.value = 'Myto';
      text.dispatchEvent(new Event('input'));
      pick('opening.goods.add', 'Złoto');
    };
    const base = tributes();
    const lastRule = ScriptSchema.parse({
      ...base,
      folders: base.folders.map((folder, at) =>
        at === 1 ? { ...folder, rules: [...folder.rules, { ...folder.rules[0], id: 'r999999999' }] } : folder,
      ),
    });
    const { model, toasts } = await openTab(lastRule);
    fill();
    const before = model.main.script;
    click(keyed('opening.add'));
    expect([model.main.script, toasts.at(-1)]).toEqual([
      before,
      'Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.',
    ]);
    expect(keyed<HTMLInputElement>('opening.text').value).toBe('Myto');

    document.body.replaceChildren();
    const texts = await openTab();
    const strings = texts.model.main.texts;
    texts.model.setDocument(null, 'texts', { ...strings, texts: { ...strings.texts, t999999999: {} } }, [
      'texts',
    ]);
    fill();
    click(keyed('opening.add'));
    expect(texts.toasts.at(-1)).toBe('Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.');
    expect(rulesOf(texts.model)).toHaveLength(5);
  });

  it('caps the goods at five, keeping the pick out of reach while full', async () => {
    const choices = {
      ...NO_CHOICES,
      tributeGoods: Array.from({ length: 6 }, (_, n) => ({
        slug: `g${n}`,
        name: `Towar ${n}`,
        group: false,
      })),
    };
    await openRulesStage(tributes(), choices);
    showTab('Trybuty');
    click(row('Myto'));
    for (let n = 0; n < 5; n++) pick('opening.goods.add', `Towar ${n}`);
    expect(keyed('opening.goods.add').closest<HTMLElement>('.editor-form__pick')?.hidden).toBe(true);
    expect(form().textContent).toContain('Trybut prosi najwyżej o 5 towarów.');
    click(keyed('opening.goods.4.remove'));
    expect(document.activeElement).toBe(keyed('opening.goods.3.remove'));
    expect(keyed('opening.goods.add').closest<HTMLElement>('.editor-form__pick')?.hidden).toBe(false);
  });

  it('asks before deleting a tribute rules use, and empties their lines in one step', async () => {
    const { model, history, toasts } = await openTab();
    click(deleteButton());
    const dialog = document.querySelector('dialog');
    expect(dialog?.textContent).toContain('Usunąć trybut „Okup”?');
    expect([...(dialog?.querySelectorAll('li') ?? [])].map((item) => item.textContent?.slice(0, 2))).toEqual([
      '#2',
      '#5',
    ]);
    click(buttonNamed('Usuń trybut'));
    expect(model.main.script.tributes.map((each) => each.id)).toEqual(['tr2']);
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ kind: 'openTribute', tribute: null });
    expect(toasts.at(-1)).toBe('Usunięto trybut „Okup”.');
    expect(document.activeElement).toBe(row('Myto'));
    click(deleteButton());
    expect(document.querySelector('dialog')).toBeNull();
    expect(model.main.script.tributes).toEqual([]);
    expect(document.activeElement?.textContent).toBe('Dodaj');
    history.undo();
    history.undo();
    expect(model.main.script.tributes.map((each) => each.id)).toEqual(['tr1', 'tr2']);
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ tribute: 'tr1' });
  });

  it('deletes the computer conditions that wait for a signal with it, naming what they leave unfilled', async () => {
    await openTab();
    showSignal('Atak');
    click(deleteButton());
    const notes = [...(document.querySelector('dialog')?.querySelectorAll('p') ?? [])].map(
      (note) => note.textContent,
    );
    expect(notes).toContain(
      'Znikną warunki komputerów, które czekają na ten sygnał: gracz 1 (czerwony), warunek nr 1.',
    );
    expect(notes).toContain('Trzeba będzie uzupełnić to, co na nie czekało: gracz 1 (czerwony), zadanie 1.');
  });

  it('deletes a signal a delay counts from, leaving the delay to be filled in', async () => {
    const base = tributes();
    const computer = base.computer[0];
    if (computer === undefined) throw new Error('no computer');
    const delay = { id: 'c7', kind: 'delayedChange', of: 'sg1', delaySeconds: 5 } as const;
    const { model } = await openTab({
      ...base,
      computer: [{ ...computer, conditions: [...computer.conditions, delay] }],
    });
    showSignal('Atak');
    click(deleteButton());
    const notes = [...(document.querySelector('dialog')?.querySelectorAll('p') ?? [])].map(
      (note) => note.textContent,
    );
    expect(notes).toContain(
      'Trzeba będzie uzupełnić to, co na nie czekało: gracz 1 (czerwony), warunek 8, gracz 1 (czerwony), zadanie 1.',
    );
    click(buttonNamed('Usuń sygnał'));
    expect(model.main.script.signals).toEqual([]);
    expect(model.main.script.computer[0]?.conditions).toEqual([{ ...delay, of: null }]);
  });

  it("shows a signal's senders and the computers that wait for it, and whether a rule reaches them", async () => {
    const script = tributes();
    const computer = script.computer[0];
    if (computer === undefined) throw new Error('no computer');
    await openTab({
      ...script,
      computer: [
        computer,
        {
          ...computer,
          seat: 2,
          conditions: [{ kind: 'signalRaised', signal: 'sg1', label: 'Brama', raisedAtStart: true }],
        },
      ],
    });
    showSignal('Atak');
    expect(links()).toEqual([['Nadają go', '#2']]);
    expect([...form().querySelectorAll('.editor-thing__waits li')].map((item) => item.textContent)).toEqual([
      'gracz 1 (czerwony), warunek nr 1',
      'gracz 2 (żółty), warunek nr 1 „Brama”nadany na starcie, żadna reguła nie nadaje go temu graczowi',
    ]);
  });

  it('shows every rule that names it on the list', async () => {
    await openTab();
    click(buttonNamed('Pokaż na liście (2)'));
    const numbers = [...document.querySelectorAll('.editor-rules__row .editor-rules__number')];
    expect(numbers.map((number) => number.textContent)).toEqual(['2', '5']);
    expect(document.activeElement?.closest('.editor-rules__view, .editor-rules__list')).not.toBeNull();
  });

  it('proposes a free name in the tab and in a slot alike', async () => {
    const script = tributes();
    const { model } = await openTab({ ...script, tributes: [{ id: 'tr1', label: 'Trybut 2' }] });
    addThing('Trybut');
    expect(model.main.script.tributes.at(-1)?.label).toBe('Trybut 3');
    showTab('Reguły');
    click(ruleRow(5));
    click(slot('conditions:2:slot:tribute'));
    click(buttonNamed('Nowy trybut'));
    expect(document.querySelector<HTMLInputElement>('dialog input')?.value).toBe('Trybut 4');
  });

  it('opens a tribute made in a slot that waits for it, and leaves one made in the line that opens it', async () => {
    const { model } = await openRulesStage(tributes(), GOODS);
    const name = (text: string) => {
      const field = document.querySelector<HTMLInputElement>('dialog input') as HTMLInputElement;
      rename(field, text);
    };
    click(ruleRow(5));
    click(slot('conditions:2:slot:tribute'));
    click(buttonNamed('Nowy trybut'));
    name('Danina');
    expect(model.main.script.tributes.at(-1)).toMatchObject({ id: 'tr0', label: 'Danina' });
    expect(rulesOf(model)[4]?.conditions[2]).toEqual({ kind: 'tributePaid', tribute: 'tr0' });
    expect(nameField().value).toBe('Danina');
    expect(document.activeElement).toBe(keyed('opening.payer'));

    showTab('Reguły');
    click(ruleRow(2));
    click(slot('actions:0:slot:tribute'));
    click(buttonNamed('Nowy trybut'));
    name('Myto 2');
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ tribute: 'tr3' });
    expect(document.activeElement).toBe(slot('actions:0:slot:tribute'));
  });

  it('refuses a new tribute once every number is taken', async () => {
    const { model } = await openTab({
      ...tributes(),
      tributes: Array.from({ length: MISSION_TRIBUTE_SLOTS }, (_, n) => ({ id: `tr${n}` as const })),
    });
    const add = addEntry('Trybut');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    click(add);
    expect(model.main.script.tributes).toHaveLength(MISSION_TRIBUTE_SLOTS);
  });

  it('counts the lines past those a group lists, and reads a hostile name as text', async () => {
    const base = tributes();
    const many = Array.from({ length: SHOWN_LINES + 3 }, () => ({ kind: 'withdrawTribute', tribute: 'tr1' }));
    await openTab(
      ScriptSchema.parse({
        ...base,
        tributes: [{ id: 'tr1', label: '__proto__' }],
        folders: base.folders.map((folder) => ({
          ...folder,
          rules: folder.rules.map((rule) => (rule.id === 'r1' ? { ...rule, actions: many } : rule)),
        })),
      }),
    );
    expect(rows()[0]?.[0]).toBe('__proto__');
    const withdraws = [...form().querySelectorAll('.editor-thing__group')].find(
      (group) => group.querySelector('h5')?.textContent === 'Wycofują go',
    );
    expect(withdraws?.querySelectorAll('.editor-thing__link')).toHaveLength(SHOWN_LINES);
    expect(withdraws?.textContent).toContain('i jeszcze 3');
  });
});

describe('the Liczniki tab', () => {
  it('adds a counter at nothing counted, sets where it starts, and lists the rules that use it', async () => {
    const { model, history } = await openTab(tributes(), 'Liczniki');
    addThing('Licznik');
    expect(model.main.script.counters).toEqual([{ id: 'ct1', label: 'Licznik 1', start: 0 }]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.newCounter');
    const start = keyed<HTMLInputElement>('counter.start');
    start.focus();
    start.value = '-3';
    key(start, { key: 'Enter' });
    expect(model.main.script.counters?.[0]?.start).toBe(-3);
    expect(history.nextUndo?.name.key).toBe('rules.steps.counterStart');
    // The field stays the one the author typed in, the keyboard with it, for the next value.
    expect([keyed('counter.start'), document.activeElement, start.value]).toEqual([start, start, '-3']);
    expect(form().textContent).toContain('Żadna reguła nie używa tego licznika.');
  });

  it('lets the player pick a counter before the game, and keeps at least two choices of different values', async () => {
    const { model, history } = await openTab(tributes(), 'Liczniki');
    addThing('Licznik');
    click(buttonNamed('Dodaj wybór przed grą'));
    const option = () => model.main.script.counters?.[0]?.option;
    const words = (id: string | undefined) =>
      Object.entries(model.main.texts.texts).find(([text]) => text === id)?.[1].pol;
    expect(words(option()?.title)).toBe('Licznik 1');
    expect(history.nextUndo?.name.key).toBe('rules.steps.counterOption');
    const enter = (field: string, text: string) => {
      const input = keyed<HTMLInputElement>(`counter.option.${field}`);
      input.focus();
      input.value = text;
      key(input, { key: 'Enter' });
      return input;
    };
    enter('1.label', 'ciężko');
    const shown = () => option()?.choices.map(({ value, title }) => [value, words(title)]);
    expect(shown()).toEqual([
      [0, 'Możliwość 1'],
      [1, 'ciężko'],
    ]);
    expect(enter('1.value', '0').value).toBe('1');
    expect(keyed<HTMLButtonElement>('counter.option.0.delete').getAttribute('aria-disabled')).toBe('true');
    click(buttonNamed('Usuń wybór przed grą'));
    expect(option()).toBeUndefined();
  });

  it('picks the value of a choice from the names the counter gives its values, its title following', async () => {
    const values = [
      { value: 0, label: 'brak' },
      { value: 2, label: 'miecze' },
      { value: 7, label: 'łuki' },
    ];
    const { model } = await openTab(
      ScriptSchema.parse({ ...tributes(), counters: [{ id: 'ct1', label: 'Nagroda', start: 0, values }] }),
      'Liczniki',
    );
    click(buttonNamed('Dodaj wybór przed grą'));
    const option = () => model.main.script.counters?.[0]?.option;
    const shown = () =>
      option()?.choices.map(({ value, title }) => [
        value,
        Object.entries(model.main.texts.texts).find(([text]) => text === title)?.[1].pol,
      ]);
    expect(shown()).toEqual(values.map(({ value, label }) => [value, label]));
    const add = buttonNamed('Dodaj możliwość');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    click(keyed('counter.option.2.delete'));
    expect(add.getAttribute('aria-disabled')).toBeNull();
    pick('counter.option.1.named', 'łuki');
    expect(shown()).toEqual([
      [0, 'brak'],
      [7, 'łuki'],
    ]);
    click(add);
    pick('counter.option.0.named', 'miecze');
    expect(shown()).toEqual([
      [2, 'miecze'],
      [7, 'łuki'],
      [0, 'brak'],
    ]);
  });

  it('lists a goal text that shows the counter and the computer plans that compare it, and says both lose it before deleting it', async () => {
    const base = rulesScript();
    const { model } = await openTab(
      ScriptSchema.parse({
        ...base,
        counters: [{ id: 'ct1', label: 'Punkty', start: 0 }],
        folders: base.folders.map((folder) => ({
          ...folder,
          rules: folder.rules.map((rule) => (rule.id === 'r4' ? { ...rule, objectiveCounter: 'ct1' } : rule)),
        })),
        computer: base.computer.map((seat) => ({
          ...seat,
          conditions: [
            ...seat.conditions,
            { id: 'c2', kind: 'counterIs', counter: 'ct1', comparison: 'atLeast', value: 3 },
          ],
        })),
      }),
      'Liczniki',
    );
    click(row('Punkty'));
    expect(buttonNamed('Pokaż na liście (1)')).toBeDefined();
    expect(links()).toEqual([['Pokazują', '#4']]);
    expect(form().querySelector('.editor-thing__group small')?.textContent).toBe(
      'pokazuje go w tekście celu, w miejscu %d',
    );
    expect(form().textContent).toContain('Używa go też plan komputera: gracz 1 (czerwony).');
    click(deleteButton());
    const notes = [...(document.querySelector('dialog')?.querySelectorAll('p') ?? [])].map(
      (note) => note.textContent,
    );
    expect(notes).toContain(
      'Plan komputera (gracz 1 (czerwony)) straci ten licznik: jego pole zostanie puste.',
    );
    expect(notes).toContain('Przestanie go pokazywać tekst celu: #4.');
    click(buttonNamed('Usuń licznik'));
    expect(model.main.script.computer[0]?.conditions[1]).toMatchObject({ kind: 'counterIs', counter: null });
    expect(rulesOf(model)[3]?.objectiveCounter).toBeUndefined();
  });

  it('shares a counter from a sub-map, lists the other maps’ rules that name it and names its values', async () => {
    const base = rulesScript();
    const script = (subMap: boolean): ScriptDocument =>
      ScriptSchema.parse({
        ...base,
        ...(subMap ? { header: { ...base.header, subMap: SUB_MAP } } : {}),
        counters: [{ id: 'ct1', label: subMap ? 'Fale' : 'Ludzie', start: 0 }],
        ...(subMap ? {} : { sharedCounters: [{ id: 'sc1', label: 'Broń', start: 1 }] }),
        folders: base.folders.map((folder) => ({
          ...folder,
          rules: folder.rules.map((rule) =>
            rule.id === 'r4'
              ? {
                  ...rule,
                  actions: [{ kind: 'setCounter', counter: subMap ? 'ct1' : 'sc1', value: 1 }],
                }
              : rule,
          ),
        })),
      });
    const { model, history, opens } = await openRulesStage(
      script(false),
      GOODS,
      SUB_MAP,
      undefined,
      undefined,
      script(true),
    );
    showTab('Liczniki');
    expect(rows().map(([name, detail]) => [name, detail])).toEqual([
      ['Fale', 'nr 1'],
      ['Broń', 'wspólny nr 1'],
    ]);
    click(row('Broń'));
    expect(form().textContent).toContain('Używają go inne mapy');
    const elsewhere = form().querySelector('.editor-thing__waits .editor-thing__link');
    if (elsewhere === null) throw new Error('no rule of another map listed');
    click(elsewhere);
    expect(opens).toEqual(['rule:main:r4']);
    click(buttonNamed('Nazwij wartość'));
    expect(model.main.script.sharedCounters?.[0]?.values).toEqual([{ value: 0, label: 'Wartość 1' }]);
    expect(document.activeElement).toBe(keyed('counter.values.0.label'));

    click(row('Fale'));
    click(keyed('counter.shared'));
    expect(model.main.script.sharedCounters?.[1]).toEqual({ id: 'sc2', label: 'Fale', start: 0 });
    expect(model.subMaps.get(SUB_MAP)?.script.counters).toBeUndefined();
    expect(history.nextUndo).toMatchObject({ subMap: SUB_MAP, name: { key: 'rules.steps.shareCounter' } });
    expect(document.querySelector('.editor-things__row[aria-current="true"] b')?.textContent).toBe('Fale');
  });
});
