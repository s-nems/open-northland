import { isFieldKey, isTypingTarget } from '../../hud/hotkeys.js';
import {
  HUD_TOGGLE_KEY,
  isFunctionKeyCode,
  matchesKeyboardBinding,
  REVEAL_TOGGLE_KEY,
} from '../../hud/keybindings.js';
import { showsStored, typedOver } from './stored-text.js';

/** What a key asks of the shell. */
export type ShellKey =
  | 'undo'
  | 'redo'
  | 'flatView'
  | 'help'
  | 'play'
  | 'save'
  | 'escape'
  | 'nextProblem'
  | 'previousProblem'
  | 'cleanView'
  | 'seeThrough'
  | 'frame'
  | 'grid'
  | 'search'
  | StageKey;

/** A digit that opens a stage: its place in the stages' working order, from 0. */
export interface StageKey {
  readonly stage: number;
}

/** The shell's letters; a stage's tool letters never reuse them. */
export const FLAT_VIEW_LETTER = 'v';
export const SAVE_LETTER = 's';
export const UNDO_LETTER = 'z';
export const REDO_LETTER = 'y';
/** F frames the selection or the whole map; with Ctrl, F finds in the open stage and G shows the grid. */
export const FRAME_LETTER = 'f';
export const SEARCH_LETTER = 'f';
export const GRID_LETTER = 'g';
/** The digits that open the stages, 1 the first. */
export const FIRST_STAGE_DIGIT = 1;
export const LAST_STAGE_DIGIT = 6;
/** The shell's keys that reach it from anywhere. */
export const HELP_KEY = 'F1';
export const PLAY_KEY = 'F5';
export const PROBLEM_KEY = 'F4';
export const ESCAPE_KEY = 'Escape';
/** The letters of a selection's keys with Ctrl or Cmd, in each stage that selects: the clipboard's, the
 *  duplicate's and the whole map's. */
export const CLIPBOARD_LETTERS = { copy: 'c', cut: 'x', paste: 'v', duplicate: 'd', all: 'a' } as const;
/** Keys as the keyboard prints them. */
export const ESC_NAME = 'Esc';
export const DELETE_NAME = 'Delete';
/** A letter key as the keyboard prints it: „D”. */
export const letterName = (letter: string): string => letter.toUpperCase();
/** A letter key with Ctrl as the keyboard prints it: „Ctrl + C”. */
export const ctrlName = (letter: string): string => `Ctrl + ${letterName(letter)}`;
/** The clean view takes the key that hides the game's interface: this one unless the player bound another. */
export const CLEAN_VIEW_BINDING: string = HUD_TOGGLE_KEY;
/** The see-through view takes the game's key for it: this one unless the player bound another. */
export const SEE_THROUGH_BINDING: string = REVEAL_TOGGLE_KEY;

/** Whether a key pressed on `target` reaches the map rather than a control. */
export type MapKeys = (target: EventTarget | null) => boolean;

/** The keys that walk the controls: the focus they bring means the author goes through the panels. */
const WALKING_KEYS: ReadonlySet<string> = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);
/** A list keeps its keys unless the map was pressed since it took the focus. */
const LIST_SELECTOR =
  'ul, ol, table, [role="listbox"], [role="list"], [role="grid"], [role="tree"], [role="treegrid"]';
/** A dialog or a popover keeps its keys. */
const OVERLAY_SELECTOR = 'dialog, [popover]';

/** Whether nothing has the focus, or the map's canvas. */
function nothingFocused(target: EventTarget | null, canvas?: HTMLCanvasElement): boolean {
  return (
    !(target instanceof Element) ||
    target === target.ownerDocument.body ||
    target === target.ownerDocument.documentElement ||
    (canvas === undefined ? target instanceof HTMLCanvasElement : target === canvas)
  );
}

/**
 * Which keys reach the map: with nothing focused; after a press on `canvas`, until the focus moves; and
 * on a button the pointer or the editor focused. A text field never gives its keys away, and neither do
 * a list, a dialog or a popover, nor a control the author reached walking with Tab or the arrows.
 * Watches until `signal` aborts.
 */
export function watchMapKeys(root: Window, canvas: HTMLCanvasElement, signal: AbortSignal): MapKeys {
  const options = { capture: true, signal };
  let walking = false;
  let walked = false;
  let pressed = false;
  root.addEventListener('keydown', (event) => (walking = WALKING_KEYS.has(event.key)), options);
  root.addEventListener('keyup', () => (walking = false), options);
  root.addEventListener(
    'focusin',
    () => {
      walked = walking;
      pressed = false;
    },
    options,
  );
  root.addEventListener('pointerdown', (event) => (pressed = event.target === canvas), options);
  return (target) => {
    if (nothingFocused(target, canvas)) return true;
    if (!(target instanceof Element) || isTypingTarget(target) || target.closest(OVERLAY_SELECTOR) !== null)
      return false;
    return pressed || (!walked && target.closest(LIST_SELECTOR) === null);
  };
}

const LATIN_LETTER = /^[a-z]$/i;
const LETTER_CODE_PREFIX = 'Key';
const DIGIT = /^[0-9]$/;
const DIGIT_CODE = /^Digit([0-9])$/;

/** The letter a key types, or on a layout without Latin letters the letter printed on its key. */
export function letterOf(event: KeyboardEvent): string | null {
  if (LATIN_LETTER.test(event.key)) return event.key.toLowerCase();
  if (event.code.startsWith(LETTER_CODE_PREFIX))
    return event.code.slice(LETTER_CODE_PREFIX.length).toLowerCase();
  return null;
}

/** The digit a key types, or on a layout that types another character there the digit printed on its
 *  key. */
export function digitOf(event: KeyboardEvent): number | null {
  if (DIGIT.test(event.key)) return Number(event.key);
  const printed = DIGIT_CODE.exec(event.code)?.[1];
  return printed === undefined || event.key.length !== 1 ? null : Number(printed);
}

/** The keys that step the armed brush, the road's width or the eraser's size: the brackets, and the
 *  comma and the full stop a layout that types brackets only with AltGr reaches bare. Each by the
 *  character the layout types, else by the key's place. */
export const SMALLER_KEY = '[';
export const LARGER_KEY = ']';
export const SMALLER_BARE_KEY = ',';
export const LARGER_BARE_KEY = '.';
const SMALLER_KEYS: readonly string[] = [SMALLER_KEY, SMALLER_BARE_KEY];
const LARGER_KEYS: readonly string[] = [LARGER_KEY, LARGER_BARE_KEY];
const SMALLER_CODES: ReadonlySet<string> = new Set(['BracketLeft', 'Comma']);
const LARGER_CODES: ReadonlySet<string> = new Set(['BracketRight', 'Period']);

/** The step a brush size key asks, larger (1) or smaller (-1); null for any other key. */
export function brushStepOf(event: KeyboardEvent): 1 | -1 | null {
  if (SMALLER_KEYS.includes(event.key)) return -1;
  if (LARGER_KEYS.includes(event.key)) return 1;
  if (SMALLER_CODES.has(event.code)) return -1;
  if (LARGER_CODES.has(event.code)) return 1;
  return null;
}

/** Whether a text field holds typing it has not committed. */
export type FieldTyping = (field: EventTarget | null) => boolean;

/**
 * Which text fields hold typing they have not committed: input since the field took the focus or last
 * committed with a change event, and in a field of a stored map text only while it holds another text
 * than the map's, so Esc that put the map's text back leaves none. Watches until `signal` aborts.
 */
export function watchFieldTyping(root: Window, signal: AbortSignal): FieldTyping {
  const typed = new WeakSet<EventTarget>();
  const options = { capture: true, signal };
  root.addEventListener('input', (event) => event.target !== null && typed.add(event.target), options);
  const settle = (event: Event): void => {
    if (event.target !== null) typed.delete(event.target);
  };
  root.addEventListener('change', settle, options);
  root.addEventListener('focusin', settle, options);
  return (field) => {
    if (field === null || !typed.has(field)) return false;
    const stored =
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && showsStored(field);
    return !stored || typedOver(field);
  };
}

/**
 * The shell's answer for a key, or null for a key it leaves to the focused control, the camera or a
 * stage, or to an input method composing text. Cmd stands for Ctrl on a Mac. Inside a text field the
 * letters are the field's, and so are undo and redo while the field holds typing it has not committed
 * (`typing`): its typing first, then the editor's steps. F1, F4, F5, Esc, Ctrl+S, Ctrl+F and the clean
 * view's key `clean` (a function key) reach the shell from anywhere; F5 with any modifier, since the
 * browser's own would reload the page. The see-through view's key `seeThrough` answers only where
 * `mapKeys` gives the keys to the map, so Tab keeps walking the fields, lists and dialogs; it answers held
 * too, so its repeats walk no focus away. Any other held key that toggles or walks acts once.
 */
export function shellKeyOf(
  event: KeyboardEvent,
  typing: FieldTyping,
  clean: string | null = CLEAN_VIEW_BINDING,
  seeThrough: string | null = SEE_THROUGH_BINDING,
  mapKeys: MapKeys = nothingFocused,
): ShellKey | null {
  if (event.isComposing) return null;
  if (event.key === HELP_KEY) return event.repeat ? null : 'help';
  if (matchesKeyboardBinding(event, clean) && (isFunctionKeyCode(event.code) || !isFieldKey(event)))
    return event.repeat ? null : 'cleanView';
  if (matchesKeyboardBinding(event, seeThrough) && mapKeys(event.target)) return 'seeThrough';
  if (event.key === PLAY_KEY) return 'play';
  if (event.key === ESCAPE_KEY) return 'escape';
  if (event.key === PROBLEM_KEY) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
    return event.shiftKey ? 'previousProblem' : 'nextProblem';
  }
  if (event.altKey) return null;
  const letter = letterOf(event);
  // The browser's own Ctrl+S would save the page, so the key is the editor's wherever the focus is.
  if ((event.ctrlKey || event.metaKey) && letter === SAVE_LETTER) return event.shiftKey ? null : 'save';
  // Ctrl+F finds in the open stage from a field as well; the browser's find answers where it has none.
  if ((event.ctrlKey || event.metaKey) && letter === SEARCH_LETTER && !event.shiftKey)
    return event.repeat ? null : 'search';
  const steps = (event.ctrlKey || event.metaKey) && (letter === UNDO_LETTER || letter === REDO_LETTER);
  if (isFieldKey(event) && (!steps || typing(event.target))) return null;
  if (event.ctrlKey || event.metaKey) {
    if (letter === UNDO_LETTER) return event.shiftKey ? 'redo' : 'undo';
    if (letter === REDO_LETTER && !event.shiftKey) return 'redo';
    if (letter === GRID_LETTER && !event.shiftKey && !event.repeat) return 'grid';
    return null;
  }
  if (event.shiftKey || event.repeat) return null;
  if (letter === FLAT_VIEW_LETTER) return 'flatView';
  if (letter === FRAME_LETTER) return 'frame';
  const digit = digitOf(event);
  if (digit !== null && digit >= FIRST_STAGE_DIGIT && digit <= LAST_STAGE_DIGIT)
    return { stage: digit - FIRST_STAGE_DIGIT };
  return null;
}

/** What the shell's keys do. A popover open takes every key but help, save and Esc; an armed map gives way
 *  to Esc, which cancels it, and to undo and redo, which cancel it before they step unless it is
 *  continuous. */
export interface ShellKeyActions {
  readonly openPopover: () => { close(): void } | undefined;
  readonly armed: () => { close(): void; readonly continuous: boolean } | null;
  /** Esc that nothing nearer took, pressed on `target`: the next rung of the ladder. */
  readonly escape: (target: EventTarget | null) => void;
  readonly help: () => void;
  readonly save: () => void;
  readonly play: () => void;
  readonly travel: (direction: 'undo' | 'redo') => void;
  readonly walk: (direction: 1 | -1) => void;
  readonly flatView: () => void;
  readonly grid: () => void;
  /** Fade the buildings and trees as the game's see-through view does, or show them whole again. */
  readonly seeThrough: () => void;
  /** Frame the open stage's selection, else the whole map. */
  readonly frame: () => void;
  /** Put the keyboard in the open stage's search field; false where it shows none. */
  readonly search: () => boolean;
  /** Open the stage at `index` of the working order. */
  readonly stage: (index: number) => void;
  /** Whether the editor is held still, as while a copy saves: then no key of the shell answers. */
  readonly held: () => boolean;
  /** The key that hides and shows the editor's chrome for a clean view of the world. */
  readonly cleanBinding: string | null;
  /** The key of the see-through view, which answers only where `mapKeys` gives the keys to the map. */
  readonly seeThroughBinding: string | null;
  readonly mapKeys: MapKeys;
  /** Whether the clean view shows now: then its key and Esc bring the editor back, save still saves and
   *  every other key of the shell waits. */
  readonly clean: () => boolean;
  readonly toggleClean: () => void;
}

/** Answer a keydown on the window as the shell's keys say. */
export function handleShellKey(event: KeyboardEvent, actions: ShellKeyActions, typing: FieldTyping): void {
  const key = shellKeyOf(event, typing, actions.cleanBinding, actions.seeThroughBinding, actions.mapKeys);
  if (key === null) return;
  if (actions.held()) {
    event.preventDefault();
    return;
  }
  if (actions.clean() && key !== 'save') {
    event.preventDefault();
    if (key === 'cleanView' || key === 'escape') actions.toggleClean();
    return;
  }
  const open = actions.openPopover();
  const inDialog = event.target instanceof Element && event.target.closest('dialog') !== null;
  if (key === 'search') {
    // The browser's own find answers where the editor has no search to offer.
    if (open === undefined && !inDialog && actions.search()) event.preventDefault();
    return;
  }
  if (key === 'escape') {
    // Esc undoes the innermost thing only: a control that answered it itself, as a search field emptying
    // its text or a stroke taken back, keeps it; then a popover, a dialog or an armed pick closes; then
    // the shell's ladder goes on.
    if (event.defaultPrevented) return;
    const inner = open ?? actions.armed();
    if (inner === null || inner === undefined) actions.escape(event.target);
    else inner.close();
    return;
  }
  // An open popover or the library keeps Tab walking its controls.
  if (key === 'seeThrough' && open !== undefined) return;
  event.preventDefault();
  if (key === 'help') actions.help();
  else if (key === 'save') {
    if (!event.repeat) actions.save();
  } else if (open !== undefined) return;
  else if (key === 'seeThrough') {
    if (!event.repeat) actions.seeThrough();
  } else if (key === 'cleanView') {
    // A dialog asking something keeps the editor round it.
    if (!inDialog) actions.toggleClean();
  } else if (typeof key === 'object') {
    // A dialog asking something keeps the stage it asks on.
    if (!inDialog) actions.stage(key.stage);
  } else if (key === 'play') {
    // A dialog asking something answers first; a held key starts once.
    if (!event.repeat && !inDialog) actions.play();
  } else if (key === 'undo' || key === 'redo') {
    // A continuous pick steps through what it made and goes on; any other pick ends first.
    const armed = actions.armed();
    if (armed?.continuous !== true) armed?.close();
    actions.travel(key);
  } else if (key === 'nextProblem' || key === 'previousProblem') actions.walk(key === 'nextProblem' ? 1 : -1);
  else if (key === 'grid') actions.grid();
  else if (key === 'frame') actions.frame();
  else actions.flatView();
}

/**
 * Whether the keyboard put the focus on the control inside `root` that a key event reaches. Read when
 * the focus arrives: Chromium matches `:focus-visible` on any key press, even on a control a click
 * focused, so checking it on the key itself would keep the arrows from the map after a click.
 */
export function keyboardFocusWithin(root: HTMLElement): (event: KeyboardEvent) => boolean {
  let byKeyboard = false;
  root.addEventListener('focusin', (event) => {
    byKeyboard = event.target instanceof Element && event.target.matches(':focus-visible');
  });
  return (event) => byKeyboard && event.target instanceof Node && root.contains(event.target);
}

/** The keys that walk a tab row: an arrow steps to the neighbour, round the ends; Home and End go to
 *  the first and the last. */
const ROW_STEPS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };
const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

/** Where `key` walks a row of `count` tabs from tab `at`; null for a key that does not walk it. */
export function rowWalk(key: string, at: number, count: number): number | null {
  if (key === FIRST_KEY) return 0;
  if (key === LAST_KEY) return count - 1;
  const step = ROW_STEPS[key];
  return step === undefined ? null : (at + step + count) % count;
}

/** The direction Page Up and Page Down step a list in. */
const PAGE_STEPS: Readonly<Record<string, number>> = { PageUp: -1, PageDown: 1 };
const LINE_STEPS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

/** Where `key` walks a list of `count` lines from line `at` (-1 for none yet): up and down step to the
 *  neighbour without passing an end, Home and End go to the first and the last, and with `page` lines
 *  in view Page Up and Page Down step that many. Null for a key that does not walk it. */
export function lineWalk(key: string, at: number, count: number, page = 0): number | null {
  if (count === 0) return null;
  if (key === FIRST_KEY) return 0;
  if (key === LAST_KEY) return count - 1;
  const step = page > 0 && key in PAGE_STEPS ? (PAGE_STEPS[key] ?? 0) * page : LINE_STEPS[key];
  return step === undefined ? null : Math.min(count - 1, Math.max(0, at + step));
}

/** A control of a grid: its line and its place in the line. */
export interface GridPlace {
  readonly line: number;
  readonly column: number;
}

/** A key that walks a grid, and whether Ctrl or Cmd was held with it. */
export interface GridKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Where `press` walks a list of lines that each hold `columns[line]` controls, from `at` (one tab stop per
 * list, the arrows inside). Left and right step along the line without passing its ends, Home and End go to
 * its first and last control; up and down walk the lines as {@link lineWalk} does, keeping the place in the
 * line as far as the next one reaches; Ctrl + Home and Ctrl + End go to the first control of the first and
 * the last line. Null for a key that does not walk it, or a walk that stays.
 */
export function gridWalk(press: GridKey, at: GridPlace, columns: readonly number[]): GridPlace | null {
  const { key } = press;
  const reach = columns[at.line] ?? 0;
  const whole = press.ctrlKey || press.metaKey;
  if ((key === FIRST_KEY || key === LAST_KEY) && whole) {
    const line = lineWalk(key, at.line, columns.length);
    return line === null ? null : { line, column: 0 };
  }
  if (key === FIRST_KEY || key === LAST_KEY)
    return { line: at.line, column: key === FIRST_KEY ? 0 : reach - 1 };
  const across = ROW_STEPS[key];
  if (across !== undefined) {
    const column = at.column + across;
    return column < 0 || column >= reach ? null : { line: at.line, column };
  }
  if (LINE_STEPS[key] === undefined) return null;
  const line = lineWalk(key, at.line, columns.length);
  const next = line === null ? undefined : columns[line];
  if (line === null || line === at.line || next === undefined || next === 0) return null;
  return { line, column: Math.min(at.column, next - 1) };
}
