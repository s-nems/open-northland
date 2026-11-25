import { HALF_CELLS_PER_CELL, type Language, MAP_SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  blankSiege,
  blankSiegePart,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  type Siege,
  type SiegeEdit,
  type SiegePart,
  type SiegeRefusal,
  setSiegePart,
  switchSiege,
  type TextScriptEdit,
} from '@open-northland/editor/rules';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../../i18n/index.js';
import type { MapNames } from '../names.js';
import type { ContentChoices } from './choices.js';
import { type Control, createNote, HOME_ATTRIBUTE, KEY_ATTRIBUTE, NOTE_CLASS, type Note } from './fields.js';
import { afterLandingDeleted, afterTargetDeleted, KEEP_POINT, marchKey, PORTER_POINT } from './point-keys.js';
import { siegeSections } from './siege-sections.js';
import { createSiegeTimeline } from './timeline.js';

export type SiegeWords = EditorMessages['rules']['addons']['siege'];

export interface SiegeFormDeps {
  readonly words: EditorMessages['rules']['addons'];
  readonly model: MapModel;
  readonly history: History;
  readonly choices: ContentChoices;
  readonly names: MapNames;
  /** A passing note at the bottom of the window. */
  readonly toast: (text: string) => void;
  /** Open the Players stage, where a map gets its players. */
  readonly openPlayers: () => void;
}

/** What a refusal's words are filled with: the longest a table may be, or the launch whose time a
 *  launch would share. */
export type RefusalParams = Readonly<Record<string, string | number>>;

/** How the form's sections reach the map and the session. */
export interface SiegeFormContext {
  readonly words: SiegeWords;
  readonly choices: ContentChoices;
  readonly names: MapNames;
  readonly script: () => ScriptDocument;
  readonly strings: () => StringsDocument;
  /** The language the map's texts are written in, and its short tag on a text field: „PL”. */
  readonly language: Language;
  readonly languageTag: string;
  /** The largest node of the map on each axis. */
  readonly last: { readonly x: number; readonly y: number };
  /** Commit `edit`; when the map refuses it, the controls show again what the map holds and `note`
   *  says why. Whether the map took it. */
  commit(edit: SiegeEdit | TextScriptEdit, note: Note, params?: RefusalParams): boolean;
  /** Why an edit is refused, in words. */
  refusal(refused: SiegeRefusal, params?: RefusalParams): string;
  /** A part switched on, with the values it held before it was switched off in this session. */
  partOn(part: SiegePart, note: Note): void;
  partOff(part: SiegePart, note: Note): void;
  /** Registers a control the form shows the siege through. */
  control<Shown extends Control>(control: Shown): Shown;
  /** Whether the form filled point `key` in and the author has not set it yet; marking, settling and
   *  the shift of the marks when a target or a landing goes. */
  unset(key: string): boolean;
  markUnset(keys: readonly string[]): void;
  settle(key: string): void;
  targetDeleted(target: number): void;
  landingDeleted(target: number, row: number): void;
  /** The launch the author retimed moved from row `from` to row `to`: the focus follows it there, and
   *  the row shows where it went. */
  follow(from: number, to: number): void;
  /** Hand the keyboard to the control of `key` in the form as it is drawn now, or to the first control
   *  of the row `key` names. */
  focus(key: string): void;
}

/** The parts of a siege the form keeps while they are off, for the editor session. */
type KeptParts = { -readonly [Part in SiegePart]?: NonNullable<Siege[Part]> };
const PARTS: readonly SiegePart[] = ['landings', 'catapults', 'builders', 'porters', 'towerGarrison'];
/** How long a moved launch's row shows where it went, in ms: as long as a warning's outline (UI.md
 *  "Opened rule"). */
const MOVED_ROW_MS = 1600;
const MOVED_ROW_CLASS = 'editor-addon__row--moved';

/**
 * The „Oblężenie” form (UI.md "Dodatki", RULES.md section 7): its switch, the timeline of the first
 * hour and five groups of fields, the switch and the timeline staying in view. Every change is one
 * undo step of the script; the form follows the script, undo included, and draws again only when the
 * siege, its texts or the players changed. While the siege is off the form shows, unchangeable, what
 * switching it on writes: the values it held before, kept for the editor session, or a new siege.
 */
export function createSiegeForm(deps: SiegeFormDeps): { readonly element: HTMLElement; show(): void } {
  const { model, history } = deps;
  const words = deps.words.siege;
  const scope = model.main;
  const script = (): ScriptDocument => scope.script;
  const cells = { width: scope.terrain.width, height: scope.terrain.height };
  let kept: Siege | null = null;
  const keptParts: KeptParts = {};
  let unset = new Set<string>();

  const root = element('article', 'editor-addon');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  const top = element('div', 'editor-addon__top');
  const head = element('header', 'editor-addon__head');
  const title = element('h3', 'editor-addon__title');
  write(title, deps.words.kinds.siege.name);
  const state = element('span', 'editor-addon__state');
  const switchNote = createNote();
  const toggle = createSwitch(words.switchLabel, '', (on) => (on ? switchOn() : switchOff()));
  toggle.element.setAttribute(KEY_ATTRIBUTE, 'siege');
  const switchRow = element('label', 'editor-addon__switch');
  switchRow.append(state, toggle.element);
  head.append(title, switchRow);
  const offBar = element('p', 'editor-addon__offbar');
  write(offBar, words.offBar);
  const timeline = createSiegeTimeline(words);
  top.append(head, switchNote.element, offBar, timeline.element);
  const note = element('p', 'editor-note');
  const needsSeats = element('div', 'editor-addon__needs');
  const needsText = element('p', 'editor-note');
  write(needsText, words.needsSeats);
  const toPlayers = button('on-button');
  write(toPlayers, words.toPlayers);
  toPlayers.addEventListener('click', deps.openPlayers);
  needsSeats.append(needsText, toPlayers);
  const body = element('div', 'editor-addon__body');
  const language = model.meta.language;
  const languageTag = bcp47Tag(language).toUpperCase();
  const textsNote = element('p', 'editor-note');
  write(textsNote, formatMessage(words.textsNote, { language: languageTag, name: languageName(language) }));
  root.append(top, note, needsSeats, body, textsNote);

  /** Each section as drawn: its shape, its element and the controls it shows the siege through. */
  let drawnSections: {
    readonly shape: string;
    readonly element: HTMLElement;
    readonly controls: Control[];
  }[] = [];
  let collecting: Control[] = [];
  let committing = false;
  /** The documents the form was drawn from; another document changing leaves it as it is. */
  let drawn: {
    readonly siege: Siege | undefined;
    readonly strings: StringsDocument;
    readonly seats: ScriptDocument['seats'];
  } | null = null;

  const context: SiegeFormContext = {
    words,
    choices: deps.choices,
    names: deps.names,
    script,
    strings: () => scope.strings,
    language,
    languageTag,
    last: { x: cells.width * HALF_CELLS_PER_CELL - 1, y: cells.height * HALF_CELLS_PER_CELL - 1 },
    commit,
    refusal: refusalText,
    partOn(part, partNote) {
      const siege = script().modules.siege;
      if (siege === undefined) return;
      const value = keptParts[part];
      const took = commit(setSiegePart(script(), part, value ?? blankSiegePart(siege, part)), partNote);
      if (took && value === undefined && part === 'porters') context.markUnset([PORTER_POINT]);
    },
    partOff(part, partNote) {
      commit(setSiegePart(script(), part, null), partNote);
    },
    control(control) {
      collecting.push(control);
      return control;
    },
    unset: (key) => unset.has(key),
    markUnset(keys) {
      for (const key of keys) unset.add(key);
      render();
    },
    settle(key) {
      if (unset.delete(key)) render();
    },
    targetDeleted(target) {
      unset = afterTargetDeleted(unset, target);
      render();
    },
    landingDeleted(target, row) {
      unset = afterLandingDeleted(unset, target, row);
      render();
    },
    follow(from, to) {
      // After the focus move the commit came with, as Tab leaves the retimed field.
      setTimeout(() => {
        const prefix = `launches.${from}.`;
        const key = document.activeElement?.getAttribute(KEY_ATTRIBUTE);
        if (from !== to && key?.startsWith(prefix) === true)
          context.focus(`launches.${to}.${key.slice(prefix.length)}`);
        const row = root.querySelector<HTMLElement>(`[data-row="launches.${to}"]`);
        if (row === null) return;
        row.scrollIntoView({ block: 'nearest' });
        row.classList.add(MOVED_ROW_CLASS);
        setTimeout(() => row.classList.remove(MOVED_ROW_CLASS), MOVED_ROW_MS);
      });
    },
    focus(key) {
      const control =
        root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ??
        root.querySelector(`[data-row="${key}"]`)?.querySelector<HTMLElement>('input, button');
      control?.focus();
    },
  };

  const sections = siegeSections(context);

  function switchOn(): void {
    const fresh = kept === null;
    const siege = kept ?? blankSiege(script(), cells);
    if (siege === null) return;
    if (commit(switchSiege(script(), siege), switchNote) && fresh)
      context.markUnset([KEEP_POINT, marchKey(0)]);
  }
  function switchOff(): void {
    if (commit(switchSiege(script(), null), switchNote)) deps.toast(words.offToast);
  }
  function refusalText(refused: SiegeRefusal, params: RefusalParams = {}): string {
    const menCap = refused === 'menCap' ? { max: MAP_SIEGE_BOUNDS.launchMen } : {};
    return formatMessage(words.refusals[refused], { ...params, ...menCap });
  }
  function clearNotes(): void {
    for (const line of root.querySelectorAll<HTMLElement>(`.${NOTE_CLASS}`)) setHidden(line, true);
  }
  function commit(edit: SiegeEdit | TextScriptEdit, line: Note, params: RefusalParams = {}): boolean {
    clearNotes();
    committing = true;
    try {
      if ('baseStrings' in edit) {
        commitScriptAndTextsEdit(model, history, null, edit);
        return true;
      }
      if (edit.refused === null) {
        commitScriptEdit(model, history, null, edit);
        return true;
      }
    } finally {
      committing = false;
    }
    render();
    line.say(refusalText(edit.refused, params));
    return false;
  }

  /** The focused control's key, to find it again in a form drawn anew, and where else to land. */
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

  /** Draw again only when the siege, the texts or the players changed, and then clear what the form
   *  said about an earlier edit unless this edit is the form's own. */
  function show(): void {
    const siege = script().modules.siege;
    const { strings } = scope;
    const { seats } = script();
    if (drawn !== null && drawn.siege === siege && drawn.strings === strings && drawn.seats === seats) return;
    if (!committing) clearNotes();
    render();
  }

  function render(): void {
    const siege = script().modules.siege;
    drawn = { siege, strings: scope.strings, seats: script().seats };
    if (siege !== undefined) {
      kept = siege;
      for (const part of PARTS) {
        const value = siege[part];
        if (value !== undefined) Object.assign(keptParts, { [part]: value });
      }
    }
    const on = siege !== undefined;
    const shown = siege ?? kept ?? blankSiege(script(), cells);
    write(state, on ? words.on : words.off);
    toggle.update(on, shown !== null);
    setTip(toggle.element, shown === null ? words.needsSeats : '');
    setAttribute(root, 'data-off', String(!on));
    setHidden(offBar, on || shown === null);
    setHidden(needsSeats, shown !== null);
    setHidden(textsNote, shown === null);
    write(note, `${deps.words.kinds.siege.note} ${on || shown === null ? '' : words.offNote}`.trim());
    if (shown === null) {
      setHidden(timeline.element, true);
      body.replaceChildren();
      drawnSections = [];
      return;
    }
    setHidden(timeline.element, false);
    timeline.show(shown);
    const key = focusedKey();
    let redrawn = false;
    drawnSections = sections.map((section, at) => {
      const shape = section.shape(shown, on);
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
      if (!root.contains(document.activeElement)) refocus(key);
      for (const point of unset) {
        if (root.querySelector(`[${KEY_ATTRIBUTE}="${point}.x"]`) === null) unset.delete(point);
      }
    }
    for (const section of drawnSections) for (const control of section.controls) control.show(shown, on);
  }

  return { element: root, show };
}

/** The name of a map's language in the interface's own language: „polski”, „Polish”, „Polnisch”. */
function languageName(language: Language): string {
  return new Intl.DisplayNames([bcp47Tag()], { type: 'language' }).of(bcp47Tag(language)) ?? language;
}
