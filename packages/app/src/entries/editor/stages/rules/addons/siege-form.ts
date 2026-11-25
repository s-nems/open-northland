import { HALF_CELLS_PER_CELL, MAP_SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  blankSiege,
  blankSiegePart,
  commitScriptEdit,
  commitTextEdit,
  type Siege,
  type SiegeEdit,
  type SiegePart,
  type SiegeRefusal,
  setSiegePart,
  switchSiege,
  type TextLanguage,
  type TextScriptEdit,
} from '@open-northland/editor/rules';
import { element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../i18n/index.js';
import type { MapNames } from '../names.js';
import type { ContentChoices } from './choices.js';
import { type Control, KEY_ATTRIBUTE } from './fields.js';
import { siegeSections } from './siege-sections.js';
import { createSiegeTimeline } from './timeline.js';

export type SiegeWords = EditorMessages['rules']['addons']['siege'];

export interface SiegeFormDeps {
  readonly words: EditorMessages['rules']['addons'];
  readonly model: MapModel;
  readonly history: History;
  readonly choices: ContentChoices;
  readonly names: MapNames;
}

/** How the form's sections reach the map and the session. */
export interface SiegeFormContext {
  readonly words: SiegeWords;
  readonly choices: ContentChoices;
  readonly names: MapNames;
  readonly script: () => ScriptDocument;
  readonly strings: () => StringsDocument;
  /** The language the map's texts are written in, and its short tag on a text field: „PL”. */
  readonly language: TextLanguage;
  readonly languageTag: string;
  /** The largest node of the map on each axis. */
  readonly last: { readonly x: number; readonly y: number };
  /** Commit `edit`, or say in `status` why it was refused; `max` is the longest its table may be. */
  commit(edit: SiegeEdit | TextScriptEdit, status: HTMLElement, max?: number): void;
  /** Why an edit was refused, in words; `max` is the longest its table may be. */
  refusal(refused: SiegeRefusal, max: number): string;
  /** A part switched on, with the values it held before it was switched off in this session. */
  partOn(part: SiegePart): void;
  partOff(part: SiegePart): void;
  /** Registers a control the form shows the siege through. */
  control<Shown extends Control>(control: Shown): Shown;
}

/** The parts of a siege the form keeps while they are off, for the editor session. */
type KeptParts = { -readonly [Part in SiegePart]?: NonNullable<Siege[Part]> };
const PARTS: readonly SiegePart[] = ['landings', 'catapults', 'builders', 'porters', 'towerGarrison'];

/**
 * The „Oblężenie” form (UI.md "Dodatki", RULES.md section 7): its switch, the timeline of the first
 * hour and five groups of fields. Every change is one undo step of the script; the form follows the
 * script in place, undo included. While the siege is off the form shows, unchangeable, what switching
 * it on writes: the values it held before, kept for the editor session, or a new siege.
 */
export function createSiegeForm(deps: SiegeFormDeps): { readonly element: HTMLElement; show(): void } {
  const { model, history } = deps;
  const words = deps.words.siege;
  const scope = model.main;
  const script = (): ScriptDocument => scope.script;
  const cells = { width: scope.terrain.width, height: scope.terrain.height };
  let kept: Siege | null = null;
  const keptParts: KeptParts = {};

  const root = element('article', 'editor-addon');
  const head = element('header', 'editor-addon__head');
  const title = element('h3', 'editor-addon__title');
  write(title, deps.words.kinds.siege.name);
  const state = element('span', 'editor-addon__state');
  const toggle = createSwitch(words.switchLabel, '', (on) => {
    const shown = kept ?? blankSiege(script(), cells);
    if (on && shown === null) return;
    commit(switchSiege(script(), on ? shown : null), generalStatus);
  });
  const switchRow = element('label', 'editor-addon__switch');
  switchRow.append(state, toggle.element);
  head.append(title, switchRow);
  const note = element('p', 'editor-note');
  const generalStatus = status();
  const timeline = createSiegeTimeline(words);
  const body = element('div', 'editor-addon__body');
  const language = model.meta.language;
  const languageTag = bcp47Tag(language).toUpperCase();
  const textsNote = element('p', 'editor-note');
  write(
    textsNote,
    formatMessage(words.textsNote, {
      language: languageTag,
      name: messages().mainMenu.settings.languageNames[language],
    }),
  );
  root.append(head, note, generalStatus, timeline.element, body, textsNote);

  let controls: Control[] = [];
  let shape = '';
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
    partOn(part) {
      const siege = script().modules.siege;
      if (siege === undefined) return;
      commit(setSiegePart(script(), part, keptParts[part] ?? blankSiegePart(siege, part)), generalStatus);
    },
    partOff(part) {
      commit(setSiegePart(script(), part, null), generalStatus);
    },
    control(control) {
      controls.push(control);
      return control;
    },
  };

  function status(): HTMLElement {
    const line = element('p', 'editor-addon__status');
    line.setAttribute('role', 'status');
    line.hidden = true;
    return line;
  }
  function refusalText(refused: SiegeRefusal, max: number): string {
    return formatMessage(words.refusals[refused], {
      max: refused === 'menCap' ? MAP_SIEGE_BOUNDS.launchMen : max,
    });
  }
  function commit(edit: SiegeEdit | TextScriptEdit, line: HTMLElement, max = 0): void {
    if ('baseStrings' in edit) {
      commitTextEdit(model, history, null, edit);
      return;
    }
    if (edit.refused === null) {
      commitScriptEdit(model, history, null, edit);
      return;
    }
    write(line, refusalText(edit.refused, max));
    setHidden(line, false);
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
    again?.focus();
  }

  function show(): void {
    const siege = script().modules.siege;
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
    setHidden(textsNote, shown === null);
    write(note, `${deps.words.kinds.siege.note} ${on ? '' : words.offNote}`.trim());
    for (const line of root.querySelectorAll<HTMLElement>('.editor-addon__status')) setHidden(line, true);
    if (shown === null) {
      write(generalStatus, words.needsSeats);
      setHidden(generalStatus, false);
      setHidden(timeline.element, true);
      body.replaceChildren();
      controls = [];
      shape = '';
      return;
    }
    setHidden(timeline.element, false);
    timeline.show(shown);
    const next = shapeOf(shown, on);
    if (next !== shape) {
      const key = focusedKey();
      shape = next;
      controls = [];
      body.replaceChildren(...siegeSections(context, shown));
      refocus(key);
    }
    for (const control of controls) control.show(shown, on);
  }

  return { element: root, show };
}

/** What makes the form draw anew rather than show new values: whether it may change, the parts on and
 *  the rows of each table. */
function shapeOf(siege: Siege, on: boolean): string {
  const { jobMix, attacks, towerGarrison } = siege;
  return JSON.stringify([
    on,
    PARTS.map((part) => siege[part] !== undefined),
    jobMix.length,
    attacks.launches.length,
    attacks.repeat.waves.length,
    attacks.targets.map((target) => target.landings.length),
    towerGarrison?.slots.length ?? 0,
  ]);
}
