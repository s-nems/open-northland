// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const opened = () => document.querySelector<HTMLElement>('.editor-rule');
const name = () => document.querySelector<HTMLInputElement>('.editor-rule__name');
const lines = (list: 'conditions' | 'actions') =>
  [...document.querySelectorAll<HTMLElement>('.editor-rule__line')].filter((line) =>
    line.dataset.line?.startsWith(`${list}:`),
  );
const control = (key_: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-focus]')].find((node) => node.dataset.focus === key_);
/** Alt with the up arrow on the remove button of line `line`, which moves the line one place up. */
const moveUp = (line: string) => key(control(`${line}:remove`) as Element, { key: 'ArrowUp', altKey: true });
/** The height jsdom lays every line out at, one under another. */
const LINE_PX = 40;
/** Fire drag event `type` at `node`, the pointer at `clientY`, carrying data of `types`. */
function fireDrag(node: Element, type: string, clientY: number, types: string[]): void {
  const transfer = {
    types,
    dropEffect: 'none',
    effectAllowed: 'none',
    setData: (kind: string) => types.push(kind),
    setDragImage() {},
  };
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  node.dispatchEvent(event);
}
/** Drag the grip of line `from` over each of `passing`, then over `target` at `clientY`, and let it
 *  go there, as a mouse does; the drag's data types. */
function dragGrip(
  from: string,
  target: Element,
  clientY: number,
  passing: readonly (readonly [Element, number])[] = [],
): string[] {
  const grip = document.querySelector(`[data-line="${from}:line"] .editor-rule__grip[draggable="true"]`);
  if (grip === null) throw new Error(`no grip on ${from}`);
  const types: string[] = [];
  fireDrag(grip, 'dragstart', 0, types);
  for (const [over, y] of passing) fireDrag(over, 'dragover', y, types);
  fireDrag(target, 'dragover', clientY, types);
  fireDrag(target, 'drop', clientY, types);
  // A drop another list takes draws the line anew, so the grip that hears the end has left the page.
  fireDrag(grip, 'dragend', clientY, types);
  return types;
}
/** Lay the opened rule's lines out one under another, as jsdom does not. */
function layLines(): void {
  const items = [...document.querySelectorAll<HTMLElement>('.editor-rule__line')];
  for (const [at, item] of items.entries())
    item.getBoundingClientRect = () => new DOMRect(0, at * LINE_PX, LINE_PX, LINE_PX);
}
/** Drag the grip of line `from` and let it go over the lower half of line `over`. */
function dragLine(from: string, over: string): void {
  layLines();
  const target = document.querySelector(`[data-line="${over}:line"]`);
  if (target === null) throw new Error(`no line ${over}`);
  dragGrip(from, target, target.getBoundingClientRect().top + (LINE_PX * 3) / 4);
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the opened rule', () => {
  it('opens the clicked rule with its sentence, its conditions and its actions, a shortcut pair as one', async () => {
    await openRulesStage();
    expect(opened()?.hidden).toBe(true);
    click(ruleRow(3));
    expect(opened()?.hidden).toBe(false);
    expect(document.querySelector('.editor-rule__words-all')?.textContent).toContain('odpadł z gry');
    expect(lines('conditions')).toHaveLength(2);
    expect(lines('conditions')[1]?.hasAttribute('data-pause')).toBe(true);
    expect(lines('actions')).toHaveLength(2);
  });

  it('repeats the rule for the seats ticked in the list its field opens, as undo steps', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(2));
    const face = control('ruleSeats');
    if (face === undefined) throw new Error('no field');
    expect(face.textContent).toBe('Nie powtarzaj');
    expect(face.getAttribute('aria-expanded')).toBe('false');
    click(face);
    expect(face.getAttribute('aria-expanded')).toBe('true');
    click(control('ruleSeats:all') as Element);
    expect(rulesOf(model)[1]?.seats).toEqual([0, 1, 2]);
    expect(face.textContent).toBe('Gracze 0-2');
    expect(history.nextUndo?.name.key).toBe('rules.steps.ruleSeats');
    const box = control('ruleSeats:1');
    if (!(box instanceof HTMLInputElement)) throw new Error('no box');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(rulesOf(model)[1]?.seats).toEqual([0, 2]);
    expect(face.textContent).toBe('Gracze 0, 2');
    click(control('ruleSeats:none') as Element);
    expect(rulesOf(model)[1]?.seats).toBeUndefined();
    expect(history.nextUndo?.name.key).toBe('rules.steps.ruleOnce');
  });

  it('renames the rule as one undo step, and leaves the field with Esc unchanged', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(2));
    const field = name();
    if (field === null) throw new Error('no name field');
    field.value = 'Fala';
    field.dispatchEvent(new Event('change'));
    expect(rulesOf(model)[1]?.label).toBe('Fala');
    expect(history.nextUndo?.name.key).toBe('rules.steps.label');
    name()?.focus();
    const again = name();
    if (again === null) throw new Error('no name field');
    again.value = 'Inna';
    key(again, { key: 'Escape' });
    expect(again.value).toBe('Fala');
    expect(document.activeElement).not.toBe(again);
  });

  it('switching to „Powtarzaj” writes the pause last and says so; „Raz” takes it out again', async () => {
    const { model, toasts, words } = await openRulesStage();
    click(ruleRow(1));
    click(buttonNamed(words.rules.opened.repeat));
    expect(rulesOf(model)[0]?.conditions).toEqual([{ kind: 'always' }, { kind: 'timePassed', seconds: 60 }]);
    expect(lines('conditions').at(-1)?.hasAttribute('data-pause')).toBe(true);
    expect(toasts.at(-1)).toBe(
      'Reguła się powtarza, więc edytor dopisał ostatni warunek: „nie częściej niż co 1 min”.',
    );
    click(buttonNamed(words.rules.opened.once));
    expect(rulesOf(model)[0]?.conditions).toEqual([{ kind: 'always' }]);
    expect(toasts.at(-1)).toBe('Edytor usunął linię „nie częściej niż co 1 min”, którą sam dopisał.');
  });

  it('removes the pause on request, warns of the unpaced repeats and gives the pause back from the warning', async () => {
    const { model, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('conditions:1:remove') as Element);
    expect(rulesOf(model)[2]?.conditions).toEqual([{ kind: 'seatDefeated', seat: 2 }]);
    expect(toasts.at(-1)).toBe(
      'Usunięto „nie częściej niż co 1 min”: bez odstępu reguła zadziała przy każdym sprawdzeniu, co 3 s, dopóki warunki są spełnione.',
    );
    const warning = buttonNamed('Powtarza się co 3 s, dopóki warunki są spełnione.');
    click(warning);
    expect(document.activeElement).toBe(control('pause'));
    click(control('pause') as Element);
    expect(rulesOf(model)[2]?.conditions.at(-1)).toEqual({ kind: 'timePassed', seconds: 60 });
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe(
      'conditions:1:line',
    );
  });

  it('opens the rule an undo changed and puts the keyboard on the line that changed', async () => {
    const { model, history, stage } = await openRulesStage();
    click(ruleRow(1));
    moveUp('actions:2');
    click(ruleRow(3));
    history.undo();
    stage.travelled();
    expect(rulesOf(model)[0]?.actions.map((line) => line.kind)[1]).toBe('revealArea');
    expect(ruleRow(1).getAttribute('aria-selected') ?? ruleRow(1).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:1:line');
  });

  it('drops an action dragged by its grip where it is let go, as one step, the keyboard on it', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(1));
    dragLine('actions:0', 'actions:2');
    expect(rulesOf(model)[0]?.actions.map((line) => line.kind)).toEqual([
      'revealArea',
      'switchOnRule',
      'showPage',
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveAction');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:2:line');
  });

  it('moves a condition by its grip, but keeps the pause the editor wrote last', async () => {
    const { model, history, toasts, words } = await openRulesStage();
    click(ruleRow(3));
    expect(
      document.querySelector('[data-line="conditions:1:line"] .editor-rule__grip[draggable="true"]'),
    ).toBe(null);
    dragLine('conditions:0', 'conditions:1');
    expect(rulesOf(model)[2]?.conditions.map((line) => line.kind)).toEqual(['seatDefeated', 'timePassed']);
    key(control('conditions:0:remove') as Element, { key: 'ArrowDown', altKey: true });
    expect(rulesOf(model)[2]?.conditions.map((line) => line.kind)).toEqual(['seatDefeated', 'timePassed']);
    expect(toasts.at(-1)).toBe(words.rules.opened.timeStays);
    expect(history.nextUndo).toBe(null);
  });

  it('moves a line dropped on a rule of the list to the end of that rule, the opened rule staying open', async () => {
    const { model, history, toasts, stage } = await openRulesStage();
    click(ruleRow(1));
    dragGrip('actions:1', ruleRow(4), 0);
    expect(rulesOf(model)[0]?.actions.map((line) => line.kind)).toEqual(['showPage', 'switchOnRule']);
    expect(rulesOf(model)[3]?.actions.map((line) => line.kind)).toEqual(['winMatch', 'revealArea']);
    expect(history.nextUndo?.name.key).toBe('rules.steps.actionToRule');
    expect(toasts.at(-1)).toBe('Przeniesiono skutek do reguły #4.');
    expect(lines('actions')).toHaveLength(2);
    expect(ruleRow(1).getAttribute('aria-current')).toBe('true');
    history.undo();
    stage.travelled();
    expect(rulesOf(model)[0]?.actions).toHaveLength(3);
    expect(rulesOf(model)[3]?.actions).toHaveLength(1);
    expect(ruleRow(1).getAttribute('aria-current')).toBe('true');
    // The rule the line is in takes no drop; a condition joins a repeating rule before its pause.
    dragGrip('actions:1', ruleRow(1), 0);
    expect(rulesOf(model)[0]?.actions).toHaveLength(3);
    click(ruleRow(2));
    dragGrip('conditions:0', ruleRow(3), 0);
    expect(rulesOf(model)[2]?.conditions.map((line) => line.kind)).toEqual([
      'seatDefeated',
      'groupInArea',
      'timePassed',
    ]);
  });

  it('refuses to move the time that paces a repeating rule to another rule, saying why on the row', async () => {
    const base = rulesScript();
    // Rule #3 repeats every 30 s while player 2 is out of the game: its interval is its first line.
    const paced = { kind: 'timePassed', seconds: 30 } as const;
    const script = {
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r3' ? { ...rule, conditions: [paced, ...rule.conditions.slice(0, 1)] } : rule,
        ),
      })),
    };
    const { model, words } = await openRulesStage(script);
    click(ruleRow(3));
    const types = dragGrip('conditions:0', ruleRow(1), 0);
    expect(rulesOf(model)[2]?.conditions[0]).toEqual(paced);
    expect(rulesOf(model)[0]?.conditions).toEqual([{ kind: 'always' }]);
    // Over the row before the release: the row refuses and the note says why.
    const grip = document.querySelector(
      '[data-line="conditions:0:line"] .editor-rule__grip[draggable="true"]',
    );
    if (grip === null) throw new Error('no grip on the interval');
    fireDrag(grip, 'dragstart', 0, []);
    fireDrag(ruleRow(1), 'dragover', 0, types);
    expect(ruleRow(1).closest<HTMLElement>('li')?.dataset.lineDrop).toBe('refuses');
    expect(document.querySelector('.editor-rules__line-note')?.textContent).toBe(
      words.rules.list.lineDrop.pace,
    );
    fireDrag(grip, 'dragend', 0, types);
    expect(document.querySelectorAll('[data-line-drop]')).toHaveLength(0);
  });

  it('duplicates a line right below it as one step, the keyboard on the copy; a repeating rule’s time has none', async () => {
    const { model, history, toasts } = await openRulesStage();
    click(ruleRow(1));
    click(control('actions:1:duplicate') as Element);
    expect(rulesOf(model)[0]?.actions.map((line) => line.kind)).toEqual([
      'showPage',
      'revealArea',
      'revealArea',
      'switchOnRule',
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.duplicateAction');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:2:line');
    click(ruleRow(3));
    const pause = control('conditions:1:duplicate');
    expect(pause?.getAttribute('aria-disabled')).toBe('true');
    click(pause as Element);
    expect(rulesOf(model)[2]?.conditions).toHaveLength(2);
    expect(toasts).toEqual([]);
  });

  it('shows an undo and a redo of its name in the name field the keyboard stays in', async () => {
    const { model, history, stage } = await openRulesStage();
    click(ruleRow(1));
    const field = name();
    if (field === null) throw new Error('no name field');
    field.focus();
    field.value = ' Fala ';
    key(field, { key: 'Enter' });
    expect([rulesOf(model)[0]?.label, field.value]).toEqual(['Fala', 'Fala']);
    history.undo();
    stage.travelled();
    expect([document.activeElement, field.value]).toEqual([field, 'Odprawa']);
    history.redo();
    stage.travelled();
    expect(field.value).toBe('Fala');
  });

  it('takes no Enter of an input method as the name, and keeps an empty name from clearing it', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(1));
    const field = name();
    if (field === null) throw new Error('no name field');
    field.value = 'Odpra';
    key(field, { key: 'Enter', isComposing: true });
    expect(rulesOf(model)[0]?.label).toBe('Odprawa');
    field.value = '   ';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[0]?.label).toBe('Odprawa');
    expect(field.value).toBe('Odprawa');
  });

  it('removes the line the keyboard stands on with Delete', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(1));
    control('actions:1:remove')?.focus();
    key(document.activeElement as Element, { key: 'Delete' });
    expect(rulesOf(model)[0]?.actions.map((line) => line.kind)).toEqual(['showPage', 'switchOnRule']);
  });

  it('writes the objective text in place with the rule as one step, and leads to its row in the texts', async () => {
    const { model, history, opens, words } = await openRulesStage();
    click(ruleRow(2));
    expect(control('objective')?.closest<HTMLElement>('.editor-form__field')?.hidden).toBe(true);
    click(control('visible') as Element);
    // Switched on, the keyboard is in the new field; the way to the texts waits for a text.
    const field = control('objective') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    // Without a text the player sees nothing of the rule: the row and the field say so.
    const warning = () => document.querySelector<HTMLElement>('.editor-rule__goalwarning');
    expect([warning()?.hidden, ruleRow(2).querySelector('.editor-rules__tag--warn')?.textContent]).toEqual([
      false,
      words.rules.list.tags.goal,
    ]);
    expect(control('goalTexts')?.closest('p')?.hidden).toBe(true);
    expect(field.closest('.editor-form__field')?.textContent).toContain('Tekst celu (PL)');
    field.focus();
    field.value = ' Zbuduj osadę ';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[1]?.objective).toBe('t2');
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.objective');
    expect(warning()?.hidden).toBe(true);
    // A text led by „@” the game prints without it, in the book's accent ink, which the field says.
    const emphasis = () =>
      [...document.querySelectorAll<HTMLElement>('.editor-rule__goaltext .editor-note')].find(
        (note) => note.textContent === words.rules.opened.goalEmphasis,
      );
    expect(emphasis()?.hidden).toBe(true);
    field.value = '@Zbuduj osadę';
    key(field, { key: 'Enter' });
    expect(emphasis()?.hidden).toBe(false);
    history.undo();
    // The field stays the one the keyboard is in.
    expect(document.activeElement).toBe(field);
    click(buttonNamed(words.rules.opened.writeInTexts));
    expect(opens).toEqual(['text:t2']);
    history.undo();
    expect(rulesOf(model)[1]?.objective).toBeUndefined();
    expect(field.value).toBe('');
  });

  it('opens the rule whose objective text an undo or redo changed, the keyboard in that text', async () => {
    const { model, history, stage } = await openRulesStage();
    const write = (text: string) => {
      const field = control('objective') as HTMLInputElement;
      field.focus();
      field.value = text;
      key(field, { key: 'Enter' });
    };
    click(ruleRow(2));
    click(control('visible') as Element);
    write('Zbuduj osadę');
    click(ruleRow(1));
    moveUp('actions:2');
    click(ruleRow(2));
    // Only the text changes now, the script stays as the step before left it.
    write('Zbuduj gród');
    click(ruleRow(3));
    history.undo();
    stage.travelled();
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(ruleRow(2).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(control('objective'));
    click(ruleRow(3));
    history.redo();
    stage.travelled();
    expect([ruleRow(2).getAttribute('aria-current'), document.activeElement]).toEqual([
      'true',
      control('objective'),
    ]);
  });

  it('says under the objective that other places share its text, and gives the rule a copy of its own', async () => {
    const { model, history, words } = await openRulesStage();
    // r4's objective t1 is r2's tribute text and the title of a briefing page too.
    click(ruleRow(4));
    const line = () => document.querySelector<HTMLElement>('.editor-rule__goaltext .editor-shared');
    expect([line()?.hidden, line()?.textContent]).toEqual([
      false,
      `Ten tekst jest też w 2 innych miejscach: zmiana zmieni je wszystkie. ${words.rules.opened.shared.own}`,
    ]);
    click(buttonNamed(words.rules.opened.shared.own));
    expect([rulesOf(model)[3]?.objective, model.main.texts.texts.t2]).toEqual(['t2', { pol: 'Witaj' }]);
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ text: 't1' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.ownText');
    expect([line()?.hidden, document.activeElement]).toEqual([true, control('objective')]);
  });

  it('keeps the row a press began on through the commit the press makes of a typed objective or name', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(4));
    // The press on row 3 takes the focus from the field, which commits, before the press ends.
    const pressed = ruleRow(3);
    const field = control('objective') as HTMLInputElement;
    field.value = 'Wygraj';
    field.dispatchEvent(new Event('change'));
    expect(model.main.texts.texts.t1).toEqual({ pol: 'Wygraj' });
    expect([pressed.isConnected, ruleRow(3)]).toEqual([true, pressed]);
    const nameField = name() as HTMLInputElement;
    nameField.value = 'Zwycięstwo';
    nameField.dispatchEvent(new Event('change'));
    expect([rulesOf(model)[3]?.label, pressed.isConnected]).toEqual(['Zwycięstwo', true]);
    click(pressed);
    expect(ruleRow(3).getAttribute('aria-current')).toBe('true');
  });

  it('takes back what it said of a countdown it could not read once another rule opens', async () => {
    await openRulesStage();
    click(ruleRow(2));
    click(control('visible') as Element);
    const field = control('objectiveCountdown') as HTMLInputElement;
    field.focus();
    field.value = 'zaraz';
    field.dispatchEvent(new Event('change'));
    const note = field.closest('.editor-form__field')?.querySelector<HTMLElement>('.editor-fieldnote');
    ruleRow(3).focus();
    expect(note?.hidden).toBe(false);
    click(ruleRow(3));
    expect(note?.hidden).toBe(true);
  });

  it('refuses a new objective text once the text ids ran out, saying so under the field', async () => {
    const { model, words } = await openRulesStage();
    model.setDocument(null, 'texts', { ...model.main.texts, texts: { t999999999: { pol: 'Ostatni' } } }, [
      'texts',
    ]);
    click(ruleRow(2));
    click(control('visible') as Element);
    const field = control('objective') as HTMLInputElement;
    field.focus();
    field.value = 'Cel';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[1]?.objective).toBeUndefined();
    const note = field.closest('.editor-form__field')?.querySelector<HTMLElement>('.editor-fieldnote');
    expect([note?.hidden, note?.textContent]).toEqual([false, words.shell.noFreeId]);
    expect(document.activeElement).toBe(field);
  });
});
