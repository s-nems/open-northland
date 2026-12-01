import { HALF_CELLS_PER_CELL, type Language } from '@open-northland/data';
import type { MetaDocument, ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { IdRefusal, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  commitMetaScriptEdit,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  type MetaScriptEdit,
  type ModuleEdit,
  type ModuleNode,
  type ModuleNotice,
  type TextScriptEdit,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote, NOTE_CLASS, type Note } from '../../../shell/note.js';
import type { MapNames } from '../names.js';
import type { ContentChoices } from './choices.js';
import { type Control, HOME_ATTRIBUTE, type PointPick } from './fields.js';

/** The words every add-on form shares. */
export type FormWords = EditorMessages['rules']['addons']['form'];

/** What a form reads of the editor: the open map, its history, the content and the session. */
export interface AddonFormDeps {
  readonly words: EditorMessages['rules']['addons'];
  readonly shell: EditorMessages['shell'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly choices: ContentChoices;
  readonly names: MapNames;
  /** A passing note at the bottom of the window. */
  readonly toast: (text: string) => void;
  readonly map: FormMap;
}

/** A point of a form and its name, as the map draws it while the form shows. */
export interface FormPoint {
  readonly label: string;
  readonly point: ModuleNode;
}

/** The map a form picks its points on. */
export interface FormMap {
  /** Arm the map for the point `label` names; `write` takes the node clicked, and `back` gives the
   *  keyboard back once the pick ended. */
  pick(label: string, write: (point: ModuleNode) => void, back: () => void): void;
  /** Move the view to `point`, as „Pokaż na mapie” does. */
  showPoint(point: ModuleNode): void;
}

/** An edit a form commits: of a module, of a module and the map's texts, refused once a new text found
 *  no id left, or of the meta document. */
export type FormEdit<Refusal extends string> =
  | ModuleEdit<Refusal>
  | (TextScriptEdit & { readonly refused: IdRefusal | null })
  | (MetaScriptEdit & { readonly refused: Refusal | null });

/** What a refusal's words are filled with, such as the longest a table may be. */
export type RefusalParams = Readonly<Record<string, string | number>>;

/** How a form's groups reach the map and the session. */
export interface FormContext<Value, Refusal extends string> {
  readonly form: FormWords;
  readonly choices: ContentChoices;
  readonly names: MapNames;
  readonly script: () => ScriptDocument;
  readonly strings: () => StringsDocument;
  readonly meta: () => MetaDocument;
  /** The language the map's texts are written in, and its short tag on a text field: „PL”. */
  readonly language: Language;
  readonly languageTag: string;
  /** The largest node of the map on each axis. */
  readonly last: { readonly hx: number; readonly hy: number };
  /** Commit `edit`; when the map refuses it, the controls show again what the map holds and `note`
   *  says why. Whether the map took it. */
  commit(edit: FormEdit<Refusal>, note: Note, params?: RefusalParams): boolean;
  /** Why an edit is refused, in words. */
  refusal(refused: Refusal, params?: RefusalParams): string;
  /** `note` says `text` in place of what the form said about earlier edits, as for a press the form
   *  refuses before it reaches the map. */
  say(note: Note, text: string): void;
  /** Registers a control the form shows the value through. */
  control<Shown extends Control<Value>>(control: Shown): Shown;
  /** „Wskaż na mapie” of the point `label` names. */
  pick(label: string): PointPick;
  /** Whether the form filled value `key` in and the author has not set it yet; marking and settling
   *  it, and moving the marks when a row goes (`shift` maps the marked keys to the ones that stay). */
  unset(key: string): boolean;
  markUnset(keys: readonly string[]): void;
  settle(key: string): void;
  shiftUnset(shift: (keys: ReadonlySet<string>) => Set<string>): void;
  /** The notice at `key` whose title the author emptied this session, which a title written there
   *  brings back with its second line; forgotten once rows move or the form draws a group anew. */
  keptNotice(key: string): ModuleNotice | undefined;
  keepNotice(key: string, notice: ModuleNotice | undefined): void;
  /** The row the author changed through its field `field` moved from row `from` to row `to` of
   *  `table`: the focus follows it there, to the field it was on or, when the drawing took the focus,
   *  to `field`, and the row shows where it went. */
  follow(table: string, from: number, to: number, field: string): void;
  /** Hand the keyboard to the control of `key` in the form as it is drawn now, or to the first field
   *  of the row `key` names, past the delete buttons of its goods. */
  focus(key: string): void;
}

/** The shape a group draws anew on, from the values that decide it. */
export const shapeOf = (...values: readonly unknown[]): string => JSON.stringify(values);

/** A group of a form: what makes it draw anew rather than show new values, and how it is drawn. */
export interface FormSection<Value> {
  shape(value: Value, on: boolean): string;
  build(value: Value): HTMLElement;
}

/** One add-on's part of its form: its value in the map, what switching it on writes, its groups. */
export interface AddonFormSpec<Value, Refusal extends string> {
  /** The key of the form's switch and its name. */
  readonly key: string;
  readonly name: string;
  /** The one sentence of what the add-on does in the game. */
  readonly note: string;
  /** The add-on in the map now; undefined while it is off. */
  read(): Value | undefined;
  /** What switching on writes when the form kept nothing this session; null when the map cannot take
   *  the add-on, and `needs` says why. */
  blank(): Value | null;
  /** What else draws the form anew when it changes: the texts, the players. */
  watched(): readonly unknown[];
  /** Why switching `value` on waits for the author, null when it may be switched on now. */
  waits?(value: Value): string | null;
  switchOn(value: Value): FormEdit<Refusal>;
  switchOff(): FormEdit<Refusal>;
  /** The keys of the values of a new add-on that the editor filled in for the author to set. */
  filled(value: Value): readonly string[];
  refusal(refused: Refusal, params: RefusalParams): string;
  sections(ctx: FormContext<Value, Refusal>): readonly FormSection<Value>[];
  /** The points of `value` the map draws while the form shows. */
  points?(value: Value): readonly FormPoint[];
  /** What the form says while the map cannot take the add-on, and the stage that fixes it; none for an
   *  add-on every map takes. */
  readonly needs?: { readonly text: string; readonly action?: { readonly label: string; run(): void } };
  /** Whether the form writes texts of the map, so it says how. */
  readonly writesTexts: boolean;
  /** A part over the groups that stays in view with the switch, as the siege's first hour. */
  readonly top?: { readonly element: HTMLElement; show(value: Value): void };
  /** Hears every value the map held while the form was shown, to keep parts of it for the session. */
  remember?(value: Value): void;
  /** Why the editor keeps the add-on as the map holds it: the form then shows it unchangeable under
   *  this note, its switch unavailable, and commits nothing. */
  readonly locked?: string;
}

/** A drawn form: its element, and `show`, which draws it again when what it shows changed. */
export interface AddonForm {
  readonly element: HTMLElement;
  /** Keep up with the map; draw again only while `visible`. */
  show(visible: boolean): void;
  /** The add-on's points while it is on, none while it is off. */
  points(): readonly FormPoint[];
}

/** How long a moved row shows where it went, in ms: as long as a warning's outline. */
const MOVED_ROW_MS = 1600;
const MOVED_ROW_CLASS = 'editor-addon__row--moved';

/**
 * An add-on's form: its switch staying in view with `top`, one sentence of what it
 * does and its groups. Every change is one undo step; the form follows the map, undo included, and
 * draws again only when the add-on or what it `watched` changed, and then only the groups whose shape
 * changed. While the add-on is off the form shows, unchangeable, what switching it on writes: the value
 * it held before, kept for the editor session, or a new one.
 */
export function createAddonForm<Value, Refusal extends string>(
  deps: AddonFormDeps,
  spec: AddonFormSpec<Value, Refusal>,
): AddonForm {
  const { model, history } = deps;
  const form = deps.words.form;
  const { scope } = deps;
  const cells = { width: scope.terrain.width, height: scope.terrain.height };
  let kept: Value | null = null;
  let unset = new Set<string>();
  const keptNotices = new Map<string, ModuleNotice>();

  const root = element('article', 'editor-addon');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  const top = element('div', 'editor-addon__top');
  const head = element('header', 'editor-addon__head');
  const title = element('h3', 'editor-addon__title');
  write(title, spec.name);
  const state = element('span', 'editor-addon__state');
  const switchNote = createNote();
  const toggle = createSwitch(formatMessage(form.switchLabel, { name: spec.name }), '', (on) =>
    on ? switchOn() : switchOff(),
  );
  toggle.element.setAttribute(KEY_ATTRIBUTE, spec.key);
  const switchRow = element('label', 'editor-addon__switch');
  switchRow.append(state, toggle.element);
  head.append(title, switchRow);
  const offBar = element('p', 'editor-addon__offbar');
  write(offBar, form.offBar);
  top.append(head, switchNote.element, offBar);
  const { locked } = spec;
  if (locked !== undefined) {
    const lockedBar = element('p', 'editor-addon__offbar editor-addon__locked', GLYPH.lock);
    lockedBar.append(locked);
    top.append(lockedBar);
  }
  if (spec.top !== undefined) top.append(spec.top.element);
  const note = element('p', 'editor-note');
  const needs = element('div', 'editor-addon__needs');
  const needsText = element('p', 'editor-note');
  write(needsText, spec.needs?.text ?? '');
  needs.append(needsText);
  const action = spec.needs?.action;
  if (action !== undefined) {
    const go = button('on-button');
    write(go, action.label);
    go.addEventListener('click', () => action.run());
    needs.append(go);
  }
  const body = element('div', 'editor-addon__body');
  const language = model.meta.language;
  const languageTag = bcp47Tag(language).toUpperCase();
  const textsNote = element('p', 'editor-note');
  write(textsNote, formatMessage(form.textsNote, { language: languageTag, name: languageName(language) }));
  root.append(top, note, needs, body, textsNote);

  /** Each group as drawn: its shape, its element and the controls it shows the value through. */
  let drawnSections: {
    readonly shape: string;
    readonly element: HTMLElement;
    readonly controls: Control<Value>[];
  }[] = [];
  let collecting: Control<Value>[] = [];
  let committing = false;
  /** Whether the form is drawing, and whether something asked it to draw again meanwhile. */
  let rendering = false;
  let again = false;
  /** What the form was drawn from; anything else changing leaves it as it is. */
  let drawn: readonly unknown[] | null = null;

  const context: FormContext<Value, Refusal> = {
    form,
    choices: deps.choices,
    names: deps.names,
    script: () => scope.script,
    strings: () => scope.strings,
    meta: () => model.meta,
    language,
    languageTag,
    last: { hx: cells.width * HALF_CELLS_PER_CELL - 1, hy: cells.height * HALF_CELLS_PER_CELL - 1 },
    commit,
    refusal: (refused, params = {}) => spec.refusal(refused, params),
    say(line, text) {
      clearNotes();
      line.say(text);
    },
    control(control) {
      collecting.push(control);
      return control;
    },
    pick: (label) => ({
      label: form.pickPoint,
      run: (put, back) => deps.map.pick(label, put, back),
      show: (point) => deps.map.showPoint(point),
      shell: deps.shell,
    }),
    unset: (key) => unset.has(key),
    markUnset(keys) {
      for (const key of keys) unset.add(key);
      render();
    },
    settle(key) {
      if (unset.delete(key)) render();
    },
    shiftUnset(shift) {
      unset = shift(unset);
      render();
    },
    keptNotice: (key) => keptNotices.get(key),
    keepNotice(key, notice) {
      if (notice === undefined) keptNotices.delete(key);
      else keptNotices.set(key, notice);
    },
    follow(table, from, to, field) {
      keptNotices.clear();
      // After the focus move the commit came with, as Tab leaves the changed field.
      setTimeout(() => {
        const prefix = `${table}.${from}.`;
        const focused = document.activeElement;
        const key = focused?.getAttribute(KEY_ATTRIBUTE);
        if (from !== to && key?.startsWith(prefix) === true)
          context.focus(`${table}.${to}.${key.slice(prefix.length)}`);
        else if (!root.contains(focused)) context.focus(`${table}.${to}.${field}`);
        const row = root.querySelector<HTMLElement>(`[data-row="${table}.${to}"]`);
        if (row === null) return;
        row.scrollIntoView({ block: 'nearest' });
        row.classList.add(MOVED_ROW_CLASS);
        setTimeout(() => row.classList.remove(MOVED_ROW_CLASS), MOVED_ROW_MS);
      });
    },
    focus(key) {
      const control =
        root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ??
        root
          .querySelector(`[data-row="${key}"]`)
          ?.querySelector<HTMLElement>('input, button:not(.editor-addon__remove)');
      control?.focus();
    },
  };

  const sections = spec.sections(context);

  function switchOn(): void {
    const fresh = kept === null;
    const value = kept ?? spec.blank();
    if (value === null) return;
    if (commit(spec.switchOn(value), switchNote) && fresh) context.markUnset(spec.filled(value));
  }
  function switchOff(): void {
    if (commit(spec.switchOff(), switchNote)) deps.toast(formatMessage(form.offToast, { name: spec.name }));
  }
  function clearNotes(): void {
    for (const line of root.querySelectorAll<HTMLElement>(`.${NOTE_CLASS}`)) setHidden(line, true);
  }
  function commit(edit: FormEdit<Refusal>, line: Note, params: RefusalParams = {}): boolean {
    // A field the drawing takes away fires its change as it loses the focus; that is no edit of the
    // author's, and its row may hold another value by now.
    if (rendering || locked !== undefined) return false;
    clearNotes();
    committing = true;
    try {
      if ('baseStrings' in edit) {
        if (edit.refused === null) {
          commitScriptAndTextsEdit(model, history, edit);
          return true;
        }
      } else if (edit.refused === null) {
        if ('baseMeta' in edit) commitMetaScriptEdit(model, history, edit);
        else commitScriptEdit(model, history, edit);
        return true;
      }
    } finally {
      committing = false;
    }
    render();
    // Only a text edit is refused for an id it found none left of.
    const why = 'baseStrings' in edit ? null : edit.refused;
    line.say(why === null ? form.noFreeId : spec.refusal(why, params));
    return false;
  }

  /** The focused control's key, to find it again in a form drawn anew. */
  function focusedKey(): string | null {
    const focused = document.activeElement;
    return focused instanceof HTMLElement && root.contains(focused)
      ? focused.getAttribute(KEY_ATTRIBUTE)
      : null;
  }
  function refocus(key: string | null): void {
    if (key === null) return;
    const table = key.split('.')[0];
    const again =
      root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ??
      root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${table}.add"]`);
    (again ?? root).focus({ preventScroll: true });
  }
  /** Whether a control of value `key` is drawn: the value's own, or one of its parts (a point's x). */
  function drawnControl(key: string): boolean {
    return root.querySelector(`[${KEY_ATTRIBUTE}="${key}"], [${KEY_ATTRIBUTE}^="${key}."]`) !== null;
  }

  /** Keep the value for the session; draw again while visible, only when the add-on or what the form
   *  watches changed, and then clear what the form said about an earlier edit unless this edit is the
   *  form's own. */
  function show(visible: boolean): void {
    const value = spec.read();
    if (value !== undefined) {
      kept = value;
      spec.remember?.(value);
    }
    if (!visible) return;
    const now = [value, ...spec.watched()];
    if (drawn !== null && drawn.length === now.length && drawn.every((held, at) => held === now[at])) return;
    if (!committing) clearNotes();
    render();
  }

  /** Draw what the map holds; a call while drawing draws once more after. */
  function render(): void {
    if (rendering) {
      again = true;
      return;
    }
    rendering = true;
    try {
      do {
        again = false;
        draw();
      } while (again);
    } finally {
      rendering = false;
    }
  }

  function draw(): void {
    const value = spec.read();
    drawn = [value, ...spec.watched()];
    if (value !== undefined) kept = value;
    const on = value !== undefined;
    // A locked add-on that is off has nothing to show: switching it on is what the lock keeps out.
    const shown = locked === undefined ? (value ?? kept ?? spec.blank()) : (value ?? null);
    const editable = on && locked === undefined;
    write(state, on ? form.on : form.off);
    const waits = on || shown === null ? null : (spec.waits?.(shown) ?? null);
    toggle.update(on, locked === undefined && shown !== null && waits === null);
    setTip(toggle.element, locked ?? (shown === null ? (spec.needs?.text ?? '') : (waits ?? '')));
    setAttribute(root, 'data-off', String(!on));
    setHidden(offBar, on || shown === null);
    setHidden(needs, shown !== null || locked !== undefined);
    setHidden(textsNote, shown === null || locked !== undefined || !spec.writesTexts);
    write(note, joinSentences(deps.shell, [spec.note, on || shown === null ? '' : form.offNote]));
    if (spec.top !== undefined) setHidden(spec.top.element, shown === null);
    if (shown === null) {
      body.replaceChildren();
      drawnSections = [];
      return;
    }
    spec.top?.show(shown);
    const key = focusedKey();
    let redrawn = false;
    drawnSections = sections.map((section, at) => {
      const shape = section.shape(shown, editable);
      const old = drawnSections[at];
      if (old?.shape === shape) return old;
      collecting = [];
      const element = section.build(shown);
      if (old === undefined) body.append(element);
      else old.element.replaceWith(element);
      redrawn = true;
      return { shape, element, controls: collecting };
    });
    if (redrawn) {
      // A group drawn anew may hold other rows at the same places.
      keptNotices.clear();
      if (!root.contains(document.activeElement)) refocus(key);
      for (const held of unset) if (!drawnControl(held)) unset.delete(held);
    }
    for (const section of drawnSections)
      for (const control of section.controls) control.show(shown, editable);
  }

  function points(): readonly FormPoint[] {
    const value = spec.read();
    return value === undefined ? [] : (spec.points?.(value) ?? []);
  }

  return { element: root, show, points };
}

/** The name of a map's language in the interface's own language: „polski”, „Polish”, „Polnisch”. */
function languageName(language: Language): string {
  return new Intl.DisplayNames([bcp47Tag()], { type: 'language' }).of(bcp47Tag(language)) ?? language;
}
