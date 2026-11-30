// @vitest-environment jsdom

import { addLine } from '@open-northland/editor/rules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { TABLES } from '../../../../../../../map-import/test/support/maps.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  searchRules,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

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

vi.mock('../../../../../../src/entries/editor/stages/rules/slots/raw-names.js', () => ({
  rawLineNames: () => Promise.resolve(TABLES.script),
}));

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
    expect(rulesOf(model)[0]?.conditions).toEqual([{ op: 'True' }, { op: 'TimeGone', seconds: 60 }]);
    expect(lines('conditions').at(-1)?.hasAttribute('data-pause')).toBe(true);
    expect(toasts.at(-1)).toBe(
      'Reguła się powtarza, więc edytor dopisał ostatni warunek: „nie częściej niż co 1 min”.',
    );
    click(buttonNamed(words.rules.opened.once));
    expect(rulesOf(model)[0]?.conditions).toEqual([{ op: 'True' }]);
    expect(toasts.at(-1)).toBe('Edytor usunął linię „nie częściej niż co 1 min”, którą sam dopisał.');
  });

  it('removes the pause on request, warns of the unpaced repeats and gives the pause back from the warning', async () => {
    const { model, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('conditions:1:remove') as Element);
    expect(rulesOf(model)[2]?.conditions).toEqual([{ op: 'PlayerDied', player: 2 }]);
    expect(toasts.at(-1)).toBe(
      'Usunięto „nie częściej niż co 1 min”: bez odstępu reguła zadziała przy każdym sprawdzeniu, co 3 s, dopóki warunki są spełnione.',
    );
    const warning = buttonNamed('Powtarza się co 3 s, dopóki warunki są spełnione.');
    click(warning);
    expect(document.activeElement).toBe(control('pause'));
    click(control('pause') as Element);
    expect(rulesOf(model)[2]?.conditions.at(-1)).toEqual({ op: 'TimeGone', seconds: 60 });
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
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)[1]).toBe('ExploreArea');
    expect(ruleRow(1).getAttribute('aria-selected') ?? ruleRow(1).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:1:line');
  });

  it('moves an action one place with Alt and an arrow as one step, the keyboard staying on its control', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(1));
    moveUp('actions:2');
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual([
      'PlayCutscene',
      'ActivateMission',
      'ExploreArea',
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveAction');
    expect(document.activeElement).toBe(control('actions:1:remove'));
  });

  it('drops an action dragged by its grip where it is let go, as one step, the keyboard on it', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(1));
    dragLine('actions:0', 'actions:2');
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual([
      'ExploreArea',
      'ActivateMission',
      'PlayCutscene',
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
    expect(rulesOf(model)[2]?.conditions.map((line) => line.op)).toEqual(['PlayerDied', 'TimeGone']);
    key(control('conditions:0:remove') as Element, { key: 'ArrowDown', altKey: true });
    expect(rulesOf(model)[2]?.conditions.map((line) => line.op)).toEqual(['PlayerDied', 'TimeGone']);
    expect(toasts.at(-1)).toBe(words.rules.opened.timeStays);
    expect(history.nextUndo).toBe(null);
  });

  it('moves a line dropped on a rule of the list to the end of that rule, the opened rule staying open', async () => {
    const { model, history, toasts, stage } = await openRulesStage();
    click(ruleRow(1));
    dragGrip('actions:1', ruleRow(4), 0);
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual(['PlayCutscene', 'ActivateMission']);
    expect(rulesOf(model)[3]?.actions.map((line) => line.op)).toEqual(['MissionWon', 'ExploreArea']);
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
    expect(rulesOf(model)[2]?.conditions.map((line) => line.op)).toEqual([
      'PlayerDied',
      'FindPosByHumans',
      'TimeGone',
    ]);
  });

  it('refuses to move the time that paces a repeating rule to another rule, saying why on the row', async () => {
    const base = rulesScript();
    // Rule #3 repeats every 30 s while player 2 is out of the game: its interval is its first line.
    const paced = { op: 'TimeGone', seconds: 30 } as const;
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
    expect(rulesOf(model)[0]?.conditions).toEqual([{ op: 'True' }]);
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

  it('ends the drag of a line another rule took: no insertion line stays, and no line is carried', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(1));
    layLines();
    const over = document.querySelector('[data-line="actions:2:line"]');
    if (over === null) throw new Error('no third action');
    const types = dragGrip('actions:0', ruleRow(4), 0, [[over, LINE_PX * 4]]);
    expect(rulesOf(model)[3]?.actions).toHaveLength(2);
    expect(document.querySelectorAll('.editor-rule [data-drop], .editor-rule [data-dragged]')).toHaveLength(
      0,
    );
    // With no line carried, a rule row lights up for nothing.
    fireDrag(ruleRow(2), 'dragover', 0, types);
    expect(document.querySelectorAll('[data-line-drop]')).toHaveLength(0);
  });

  it('drops a condition dragged by its grip where it is let go, as one step', async () => {
    const script = addLine(rulesScript(), 'r4', { list: 'conditions', line: { op: 'True' } }).script;
    const { model, history } = await openRulesStage(script);
    click(ruleRow(4));
    dragLine('conditions:0', 'conditions:1');
    expect(rulesOf(model)[3]?.conditions.map((line) => line.op)).toEqual(['True', 'IsMissionDone']);
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveCondition');
  });

  it('duplicates a line right below it as one step, the keyboard on the copy; a repeating rule’s time has none', async () => {
    const { model, history, toasts } = await openRulesStage();
    click(ruleRow(1));
    click(control('actions:1:duplicate') as Element);
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual([
      'PlayCutscene',
      'ExploreArea',
      'ExploreArea',
      'ActivateMission',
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

  it('is one tab stop per list, walked with the arrows once the keyboard put the focus there', async () => {
    await openRulesStage();
    click(ruleRow(1));
    const tabStops = [...document.querySelectorAll('.editor-rule__lines')].map(
      (list) => list.querySelectorAll('[tabindex="0"]').length,
    );
    expect(tabStops).toEqual([1, 1]);
    focusArrivesBy('keyboard');
    control('actions:0:remove')?.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(control('actions:1:remove'));
    expect(pressOnFocus('ArrowUp')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    // The first line holds one control more, the button beside its page slot, so the column lands earlier.
    expect(document.activeElement).toBe(control('actions:0:flip:replay'));
  });

  it('names the empty slots it needs filled, each a link to its slot', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(5));
    // r5's last action sends everyone in no group to a point it lacks.
    const warnings = document.querySelector('.editor-rule__warnings')?.textContent;
    expect(warnings).toContain(`${words.rules.opened.fill}skutek 3: punkt.`);
    click(buttonNamed('punkt'));
    expect(document.activeElement).toBe(control('actions:2:slot:point'));
  });

  it('links the rules that switch it on or off, and opens one', async () => {
    await openRulesStage();
    click(ruleRow(2));
    const links = [...document.querySelectorAll('.editor-rule__links')].map((node) => node.textContent);
    expect(links).toEqual([
      'Włączają ją: #1 „Odprawa”.',
      'Wyłączają ją: #3.',
      'Używa: grupa „Bjarni”, obszar „Wioska”.',
    ]);
    click(buttonNamed('#1 „Odprawa”'));
    expect(ruleRow(1).getAttribute('aria-current')).toBe('true');
    expect(name()?.value).toBe('Odprawa');
  });

  it('duplicates the rule after it and opens the copy', async () => {
    const { model, words } = await openRulesStage();
    click(ruleRow(1));
    click(buttonNamed(words.rules.opened.duplicate));
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r6', 'r2', 'r3', 'r4', 'r5']);
    expect(ruleRow(2).getAttribute('aria-current')).toBe('true');
  });

  it('shows the script names under the lines while „Oryginalne nazwy” is on', async () => {
    const { stage } = await openRulesStage();
    click(ruleRow(1));
    expect(opened()?.dataset.originals).toBe('false');
    click(stage.head?.querySelector('[role="switch"]') as Element);
    expect(opened()?.dataset.originals).toBe('true');
  });

  it('puts the keyboard in the name of a rule „Dodaj regułę” adds', async () => {
    await openRulesStage();
    click(buttonNamed('Dodaj regułę'));
    expect(document.activeElement).toBe(name());
  });

  it('opens a rule asked for by id on its name, letting go of a search that hides it', async () => {
    const { stage } = await openRulesStage();
    searchRules('bjarni');
    stage.select('r4');
    expect(ruleRow(4).getAttribute('aria-current')).toBe('true');
    expect([opened()?.hidden, document.activeElement]).toEqual([false, name()]);
    stage.select('a1');
    expect(ruleRow(4).getAttribute('aria-current')).toBe('true');
    // Asked how the match ends, from another tab, the stage shows the list with the keyboard in it.
    click([...document.querySelectorAll('.editor-rules .on-tab')][1] as Element);
    stage.showEnding();
    expect(document.activeElement?.closest('.editor-rules__view')).not.toBeNull();
  });

  it('keeps the controls in place through the commit of a typed name, so the click that blurred the name lands', async () => {
    const { model, words } = await openRulesStage();
    click(ruleRow(2));
    const add = control('conditions:add');
    const field = name();
    if (add === undefined || field === null) throw new Error('no controls');
    field.value = 'Fala';
    field.dispatchEvent(new Event('change'));
    expect(rulesOf(model)[1]?.label).toBe('Fala');
    click(add);
    expect(document.querySelector('.editor-picker')?.getAttribute('aria-label')).toBe(
      words.rules.picker.conditions,
    );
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

  it('opens the rule a #n search finds', async () => {
    await openRulesStage();
    click(ruleRow(1));
    searchRules('#4');
    expect(name()?.value).toBe('');
    expect(lines('actions')).toHaveLength(1);
  });

  it('says first that a rule left out of the game is not played', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(3));
    const sentence = document.querySelector<HTMLElement>('.editor-rule__sentence');
    expect(sentence?.dataset.skipped).toBe('false');
    click(control('skip') as Element);
    expect(sentence?.dataset.skipped).toBe('true');
    expect(sentence?.textContent?.startsWith(words.rules.opened.skippedNote)).toBe(true);
  });

  it('takes a lone pause out with its ×, naming it, and warns of the unpaced repeats', async () => {
    const { model, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('conditions:0:remove') as Element);
    expect(rulesOf(model)[2]?.conditions).toEqual([{ op: 'TimeGone', seconds: 60 }]);
    click(control('conditions:0:remove') as Element);
    expect(rulesOf(model)[2]?.conditions).toEqual([]);
    expect(toasts.at(-1)).toContain('Usunięto „co 1 min”');
    expect(buttonNamed('Powtarza się co 3 s, dopóki warunki są spełnione.')).toBeDefined();
  });

  it('shows the script numbers of how many conditions must hold only with „Oryginalne nazwy”', async () => {
    const { stage } = await openRulesStage();
    click(ruleRow(3));
    const details = () =>
      [...document.querySelectorAll('.editor-rule__require [role="option"]')].map(
        (option) => option.textContent,
      );
    expect(details().some((text) => text?.includes('successfullif'))).toBe(false);
    click(stage.head?.querySelector('[role="switch"]') as Element);
    expect(details()[0]).toContain('successfullif 0');
  });

  it('shows how many conditions must hold beside a lone condition none of which must hold', async () => {
    const script = rulesScript();
    const [start] = script.folders;
    const waiting = start?.rules.map((rule) =>
      rule.id === 'r2' ? { ...rule, require: 'none' as const } : rule,
    );
    await openRulesStage({
      ...script,
      folders: script.folders.map((folder) =>
        folder === start && waiting !== undefined ? { ...folder, rules: waiting } : folder,
      ),
    });
    const require = () => document.querySelector<HTMLElement>('.editor-rule__require');
    click(ruleRow(1));
    expect(require()?.hidden).toBe(true);
    click(ruleRow(2));
    expect(require()?.hidden).toBe(false);
  });

  it('unfolds a long sentence on request', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(1));
    const sentence = document.querySelector<HTMLElement>('.editor-rule__sentence');
    expect(sentence?.dataset.folded).toBe('true');
    click(buttonNamed(words.rules.opened.showWhole));
    expect(sentence?.dataset.folded).toBe('false');
  });

  it('names a copy after its rule and opens it with the name ready, and undoing it opens the rule again', async () => {
    const { model, history, words } = await openRulesStage();
    searchRules('odprawa');
    click(ruleRow(1));
    click(buttonNamed(words.rules.opened.duplicate));
    expect(rulesOf(model)[1]?.label).toBe('Odprawa (kopia)');
    expect(document.activeElement).toBe(name());
    expect(document.querySelector<HTMLInputElement>('.editor-rules__search input')?.value).toBe('odprawa');
    history.undo();
    expect(name()?.value).toBe('Odprawa');
    expect(document.activeElement?.closest('.editor-rules__lines')).not.toBeNull();
  });

  it('opens a neighbour when the open rule is deleted, the keyboard going to the list', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(4));
    control('delete')?.focus();
    click(control('delete') as Element);
    click(buttonNamed('Usuń regułę'));
    expect(ruleRow(4).getAttribute('aria-current')).toBe('true');
    expect(lines('actions')).toHaveLength(3);
    expect(document.activeElement?.closest('.editor-rules__lines')).not.toBeNull();
    expect(words.rules.steps.deleteRules.one).toBe('usunięcie reguły');
  });

  it('removes the line the keyboard stands on with Delete', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(1));
    control('actions:1:remove')?.focus();
    key(document.activeElement as Element, { key: 'Delete' });
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual(['PlayCutscene', 'ActivateMission']);
  });

  it('writes the objective text in place with the rule as one step, and leads to its row in the texts', async () => {
    const { model, history, opens, words } = await openRulesStage();
    click(ruleRow(2));
    expect(control('goalText')?.closest<HTMLElement>('.editor-addon__field')?.hidden).toBe(true);
    click(control('visible') as Element);
    // Switched on, the keyboard is in the new field; the way to the texts waits for a text.
    const field = control('goalText') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    // Without a text the player sees nothing of the rule: the row and the field say so.
    const warning = () => document.querySelector<HTMLElement>('.editor-rule__goalwarning');
    expect([warning()?.hidden, ruleRow(2).querySelector('.editor-rules__tag--warn')?.textContent]).toEqual([
      false,
      words.rules.list.tags.goal,
    ]);
    expect(control('goalTexts')?.closest('p')?.textContent).toContain(words.rules.opened.otherLanguages);
    expect(control('goalTexts')?.hidden).toBe(true);
    expect(field.closest('.editor-addon__field')?.textContent).toContain('Tekst celu (PL)');
    field.focus();
    field.value = ' Zbuduj osadę ';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[1]?.goalText).toBe('t2');
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.goalText');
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
    expect(rulesOf(model)[1]?.goalText).toBeUndefined();
    expect(field.value).toBe('');
  });

  it('opens the rule whose objective text an undo or redo changed, the keyboard in that text', async () => {
    const { model, history, stage } = await openRulesStage();
    const write = (text: string) => {
      const field = control('goalText') as HTMLInputElement;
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
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(ruleRow(2).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(control('goalText'));
    click(ruleRow(3));
    history.redo();
    stage.travelled();
    expect([ruleRow(2).getAttribute('aria-current'), document.activeElement]).toEqual([
      'true',
      control('goalText'),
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
    expect([rulesOf(model)[3]?.goalText, model.main.strings.texts.t2]).toEqual(['t2', { pol: 'Witaj' }]);
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ text: 't1' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.ownText');
    expect([line()?.hidden, document.activeElement]).toEqual([true, control('goalText')]);
  });

  it('dims a text the objectives do not show, saying so, and says where an emptied text went', async () => {
    const { model, words } = await openRulesStage();
    click(ruleRow(4));
    const field = control('goalText') as HTMLInputElement;
    const box = field.closest<HTMLElement>('.editor-rule__goaltext');
    const said = () =>
      [...(box?.querySelectorAll<HTMLElement>('.editor-note, .editor-fieldnote') ?? [])]
        .filter((line) => !line.hidden)
        .map((line) => line.textContent);
    click(control('visible') as Element);
    expect([box?.dataset.idle, said()[0]]).toEqual(['true', words.rules.opened.goalHidden]);
    field.focus();
    field.value = ' ';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[3]?.goalText).toBeUndefined();
    // The field stays with the keyboard in it, saying what the player sees now.
    expect([box?.hidden, document.activeElement, said()]).toEqual([
      false,
      field,
      [words.rules.opened.goalEmptied],
    ]);
  });

  it('says which rule shows a text the objectives do not show yet, in place of its switch', async () => {
    const base = rulesScript();
    const shows = { op: 'SetVisible', rule: 'r4', flag: true } as const;
    const script = {
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r1' ? { ...rule, actions: [...rule.actions, shows] } : rule,
        ),
      })),
    };
    await openRulesStage(script);
    click(ruleRow(4));
    click(control('visible') as Element);
    const box = control('goalText')?.closest<HTMLElement>('.editor-rule__goaltext');
    const said = [...(box?.querySelectorAll<HTMLElement>('.editor-note') ?? [])]
      .filter((line) => !line.hidden)
      .map((line) => line.textContent);
    expect(said).toContain('Gracz zobaczy ten tekst, gdy reguła #1 „Odprawa” pokaże go w celach misji.');
  });

  it('keeps the row a press began on through the commit the press makes of a typed objective or name', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(4));
    // The press on row 3 takes the focus from the field, which commits, before the press ends.
    const pressed = ruleRow(3);
    const field = control('goalText') as HTMLInputElement;
    field.value = 'Wygraj';
    field.dispatchEvent(new Event('change'));
    expect(model.main.strings.texts.t1).toEqual({ pol: 'Wygraj' });
    expect([pressed.isConnected, ruleRow(3)]).toEqual([true, pressed]);
    const nameField = name() as HTMLInputElement;
    nameField.value = 'Zwycięstwo';
    nameField.dispatchEvent(new Event('change'));
    expect([rulesOf(model)[3]?.label, pressed.isConnected]).toEqual(['Zwycięstwo', true]);
    click(pressed);
    expect(ruleRow(3).getAttribute('aria-current')).toBe('true');
  });

  it('opens on an undo of a shared text the rule it was written from, not the first rule naming it', async () => {
    const { history, stage } = await openRulesStage();
    // t1 is r2's tribute text before it is r4's objective.
    click(ruleRow(4));
    const field = control('goalText') as HTMLInputElement;
    field.focus();
    field.value = 'Wygraj';
    key(field, { key: 'Enter' });
    click(ruleRow(3));
    history.undo();
    stage.travelled();
    expect([ruleRow(4).getAttribute('aria-current'), document.activeElement]).toEqual([
      'true',
      control('goalText'),
    ]);
  });

  it('refuses a new objective text once the text ids ran out, saying so under the field', async () => {
    const { model, words } = await openRulesStage();
    model.setDocument(null, 'strings', { ...model.main.strings, texts: { t999999999: { pol: 'Ostatni' } } }, [
      'texts',
    ]);
    click(ruleRow(2));
    click(control('visible') as Element);
    const field = control('goalText') as HTMLInputElement;
    field.focus();
    field.value = 'Cel';
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[1]?.goalText).toBeUndefined();
    const note = field.closest('.editor-addon__field')?.querySelector<HTMLElement>('.editor-fieldnote');
    expect([note?.hidden, note?.textContent]).toEqual([false, words.shell.noFreeId]);
    expect(document.activeElement).toBe(field);
  });

  it("lists the Check stage's remarks about the rule", async () => {
    const { stage, words } = await openRulesStage();
    stage.showProblems([
      {
        section: 'warning',
        check: 'terrain.unknownMaterial',
        stage: 'rules',
        message: { key: 'rules.opened.neverOn', params: {} },
        findings: [
          {
            check: 'terrain.unknownMaterial',
            subject: { subMap: null, thing: { kind: 'id', id: 'r4' } },
            message: { key: 'rules.opened.neverOn', params: {} },
            fix: null,
          },
        ],
        blocksPlay: false,
      },
    ]);
    click(ruleRow(4));
    expect(document.querySelector('.editor-rule__warnings')?.textContent).toContain(
      words.rules.opened.neverOn,
    );
  });

  it('marks a required field left empty as what keeps the game from loading the map', async () => {
    await openRulesStage();
    // r5 sends people to a point it does not name.
    click(ruleRow(5));
    const marks = [...document.querySelectorAll<HTMLElement>('.editor-rule__warnings .editor-mark')];
    expect(marks.map((mark) => mark.dataset.state)).toContain('blocking');
  });

  it('says a rule on at start without conditions runs at the start and at each switching on', async () => {
    const { words } = await openRulesStage();
    // r5 switches itself on.
    click(ruleRow(5));
    for (const at of [1, 0]) click(control(`conditions:${at}:remove`) as Element);
    expect(document.querySelector('.editor-rule__lead > span')?.textContent).toBe(
      words.rules.opened.atStartAndOnSwitch,
    );
  });

  it('edits a raw line as text: a text the editor reads becomes a sentence, one undo step back', async () => {
    const { model, history, toasts } = await openRulesStage();
    click(ruleRow(5));
    const raw = control('conditions:1:slot:raw');
    if (raw === undefined) throw new Error('no raw line');
    expect(raw.textContent).toBe('NumberOfHumansNearPos 1 2');
    click(raw);
    const field = document.querySelector<HTMLTextAreaElement>('.editor-slot-menu__input--script');
    if (field === null) throw new Error('no raw text field');
    field.value = 'IfMissionIsActive "open';
    key(field, { key: 'Enter' });
    expect(document.querySelector('.editor-slot-menu')?.textContent).toContain('Zamknij każdy cudzysłów.');
    field.value = 'IfMissionIsActive 0 9';
    key(field, { key: 'Enter' });
    await vi.waitFor(() =>
      expect(rulesOf(model)[4]?.conditions[1]).toEqual({ op: 'IfMissionIsActive', rule: 'r1' }),
    );
    expect(history.nextUndo?.name.key).toBe('rules.steps.changeCondition');
    expect(toasts.at(-1)).toBe(
      'Edytor czyta teraz tę linię jako zdanie. Wartości, które czytają jej słowa: 1, wartości w linii: 2. Nadmiarowe zostają pominięte.',
    );
    expect(control('conditions:1:slot:raw')).toBeUndefined();
    history.undo();
    expect(rulesOf(model)[4]?.conditions[1]).toEqual({
      op: 'raw',
      tokens: ['NumberOfHumansNearPos', '1', '2'],
    });
  });
});
