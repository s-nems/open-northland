import { isFieldKey, isTypingTarget } from '@open-northland/ui/hotkeys';
import {
  HUD_TOGGLE_KEY,
  isFunctionKeyCode,
  matchesKeyboardBinding,
  REVEAL_TOGGLE_KEY,
} from '@open-northland/ui/keybindings';
import { showsStored, typedOver } from '../controls/stored-text.js';

/** Whether a popover the browser shows is open, which closes itself on Esc. */
export function popoverShown(): boolean {
  try {
    return document.querySelector(':popover-open') !== null;
  } catch {
    // A browser without popovers shows none.
    return false;
  }
}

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
const HELP_KEY = 'F1';
export const PLAY_KEY = 'F5';
export const PROBLEM_KEY = 'F4';
export const ESCAPE_KEY = 'Escape';
/** The letters of a selection's keys with Ctrl or Cmd, in each stage that selects: the clipboard's, the
 *  duplicate's and the whole map's. */
export const CLIPBOARD_LETTERS = { copy: 'c', cut: 'x', paste: 'v', duplicate: 'd', all: 'a' } as const;
/** Keys as the keyboard prints them. */
export const ESC_NAME = 'Esc';
export const ALT_NAME = 'Alt';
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
/** The fields Esc leaves when they did not answer it themselves. */
const LEFT_FIELDS = 'input, textarea, select';
/** A part that holds the keyboard for the controls inside it: focusable from code alone. */
const KEYBOARD_HOLDER = '[tabindex="-1"]';

/** The field outside a dialog or a popover that `target` is, the innermost layer Esc unwinds; null for
 *  anything else. */
function fieldOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement) || !isTypingTarget(target) || !target.matches(LEFT_FIELDS))
    return null;
  return target.closest(OVERLAY_SELECTOR) === null ? target : null;
}

/** Whether `field` still holds the keyboard, or gave it to the page: else it handed it on itself. */
function keepsKeyboard(field: HTMLElement): boolean {
  const held = field.ownerDocument.activeElement;
  return held === null || held === field || held === field.ownerDocument.body;
}

/** Hand the keyboard from `field` to the nearest part round it that holds it; false where none does. */
export function keyboardToHolder(field: HTMLElement): boolean {
  const holder = field.parentElement?.closest<HTMLElement>(KEYBOARD_HOLDER);
  if (holder === null || holder === undefined) return false;
  holder.focus({ preventScroll: true, focusVisible: false });
  return true;
}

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
function digitOf(event: KeyboardEvent): number | null {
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
 * The shell's answer for a key, or null for one it leaves to the focused control, the camera, a stage or
 * an input method. Cmd stands for Ctrl. In a text field the letters are the field's, and so are undo and
 * redo while it holds uncommitted `typing`. F1, F4, F5 (any modifier), Esc, Ctrl+S, Ctrl+F and `clean`
 * reach the shell from anywhere. `seeThrough` answers only where `mapKeys` gives the keys to the map, so
 * Tab keeps walking controls, and held too, so its repeats walk no focus away; any other held toggle or
 * walk acts once.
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
  /** Esc that a focused field outside a dialog or a popover left to the shell: the keyboard leaves it for
   *  the part round it that holds the keyboard, else for the stage's panel, never for the page. */
  readonly leaveField: (field: HTMLElement) => void;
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
    // its text or a stroke taken back, keeps it; then the focused field is left; then a popover, a dialog
    // or an armed pick closes; then the shell's ladder goes on.
    if (event.defaultPrevented) return;
    const field = fieldOf(event.target);
    if (field !== null) {
      event.preventDefault();
      if (keepsKeyboard(field)) actions.leaveField(field);
      return;
    }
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
