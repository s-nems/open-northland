import { lobbySeatNumber } from '@open-northland/content/map/refusal-text';
import { STAGES, type StageId } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import { MAX_MAP_FILM_BYTES } from '@open-northland/map-format';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { searchWords } from '@open-northland/ui/parts/name-search';
import { createSearchField } from '../controls/search-field.js';
import { findsWords } from '../controls/search-words.js';
import type { EditorMessages } from '../i18n/index.js';
import { CHECK_SECONDS } from '../reading/reading.js';
import { MOVE_ARROWS } from '../shell/glyphs.js';
import {
  CLEAN_VIEW_BINDING,
  CLIPBOARD_LETTERS,
  ctrlName,
  ESC_NAME,
  FIRST_STAGE_DIGIT,
  FLAT_VIEW_LETTER,
  FRAME_LETTER,
  GRID_LETTER,
  LARGER_BARE_KEY,
  LARGER_KEY,
  LAST_STAGE_DIGIT,
  letterName,
  PLAY_KEY,
  PROBLEM_KEY,
  REDO_LETTER,
  SAVE_LETTER,
  SEARCH_LETTER,
  SEE_THROUGH_BINDING,
  SMALLER_BARE_KEY,
  SMALLER_KEY,
  UNDO_LETTER,
} from '../shell/keys.js';
import {
  BRUSH_LETTER,
  TOOLS as OBJECT_TOOLS,
  REMOVE_KEYS,
  SINGLE_LETTER,
  VARIANT_KEY,
} from '../stages/objects/tools/keys.js';
import {
  ALL_LETTER as ALL_RULES_LETTER,
  DUPLICATE_LETTER as DUPLICATE_RULES_LETTER,
  RENAME_KEY,
  DELETE_KEY as RULE_DELETE_KEY,
} from '../stages/rules/list/keys.js';
import { KEY_NAMES as REGION_KEYS } from '../stages/terrain/region/keys.js';
import { TOOL_IDS, TOOL_LETTERS } from '../stages/terrain/tools.js';
import { KEPT_AUTO_VERSIONS } from '../versions/store.js';
import { ACTUAL_SIZE_KEY, EDITOR_ZOOM_RANGE, ZOOM_IN_KEYS, ZOOM_OUT_KEYS } from '../view/camera.js';
import './help.css';

/** Bytes in the MiB the help counts a map's space for films in. */
const MIB = 1024 * 1024;
/** A zoom scale as the help prints it, in percent. */
const PERCENT = 100;
const CTRL = 'Ctrl';
const SHIFT = 'Shift';
const ALT = 'Alt';
/** The keys of the Texts table, as the keyboard prints them. */
const TAB = 'Tab';
const ENTER = 'Enter';
/** The keys that move between the list of players and what it selects, as the keyboard prints them. */
const INTO_ARROW = '→';
const OUT_ARROW = '←';
/** The points under the shortcuts, in their order. */
const NOTES = [
  'saved',
  'firstSave',
  'versions',
  'mapsFolder',
  'seats',
  'rules',
  'once',
  'clock',
  'balance',
  'films',
  'clipboard',
  'mac',
] as const;
/** The points only the desktop game makes true: a browser keeps its maps in no folder. */
const DESKTOP_NOTES: ReadonlySet<(typeof NOTES)[number]> = new Set(['mapsFolder']);

/** The keys of a shortcut: one chord, or the chords that each do the same. */
type Keys = string | readonly string[];

interface Shortcut {
  readonly keys: Keys;
  readonly does: string;
}

interface ShortcutGroup {
  readonly title: string;
  readonly rows: readonly Shortcut[];
}

const both = (...keys: readonly string[]): readonly string[] => keys;
/** What stands between the chords of one shortcut. */
const CHORD_SEPARATOR = ', ';
const plus = (...keys: readonly string[]): string => keys.join(' + ');
/** Keys that do the same, each a pair: `[ ] / , .`. */
const either = (...pairs: readonly (readonly [string, string])[]): string =>
  pairs.map((pair) => pair.join(' ')).join(' / ');

function objectKey(id: (typeof OBJECT_TOOLS)[number]['id']): string {
  return OBJECT_TOOLS.find((tool) => tool.id === id)?.key ?? '';
}

/** The shortcut table, its keys read from the code that binds them; `clean` names the clean view's. */
function shortcutGroups(words: EditorMessages, clean: string, seeThrough: string): readonly ShortcutGroup[] {
  const { groups, inputs, does } = words.help;
  const mouse = words.shell.mouse;
  const zoom = {
    least: Math.round(EDITOR_ZOOM_RANGE.min * PERCENT),
    most: Math.round(EDITOR_ZOOM_RANGE.max * PERCENT),
  };
  /** A row of `does` that works only on the stages `stages`, which it names after what it does. */
  const scoped = (keys: Keys, what: string, ...stages: readonly StageId[]): Shortcut => ({
    keys,
    does: formatMessage(words.help.scoped, {
      does: what,
      scope: stages.map((stage) => words[stage].name).join(words.shell.listJoiner),
    }),
  });
  const stages = { first: words[STAGES[0]].name, last: words[STAGES[STAGES.length - 1] ?? STAGES[0]].name };
  return [
    {
      title: groups.view,
      rows: [
        { keys: mouse.wheel, does: formatMessage(does.zoom, zoom) },
        { keys: both(mouse.middle, plus(mouse.space, mouse.left)), does: does.grab },
        { keys: both(inputs.arrows, inputs.edge), does: does.pan },
        {
          keys: both(plus(CTRL, ZOOM_IN_KEYS[0] ?? ''), plus(CTRL, ZOOM_OUT_KEYS[0] ?? '')),
          does: does.zoomKeys,
        },
        { keys: plus(CTRL, ACTUAL_SIZE_KEY), does: does.actualSize },
        { keys: letterName(FRAME_LETTER), does: does.fit },
        { keys: letterName(FLAT_VIEW_LETTER), does: does.flat },
        { keys: ctrlName(GRID_LETTER), does: does.grid },
        { keys: seeThrough, does: does.seeThrough },
        { keys: inputs.openTab, does: does.foldPanel },
        { keys: clean, does: formatMessage(does.cleanView, { key: clean }) },
      ],
    },
    {
      title: groups.tools,
      rows: [
        { keys: mouse.right, does: does.opposite },
        { keys: REGION_KEYS.deselect, does: does.putDown },
        { keys: plus(ALT, mouse.left), does: does.pick },
        {
          keys: either([SMALLER_KEY, LARGER_KEY], [SMALLER_BARE_KEY, LARGER_BARE_KEY]),
          does: does.brush,
        },
        { keys: plus(ALT, mouse.wheel), does: does.wheelBrush },
        { keys: letterName(TOOL_LETTERS.pointer), does: words.terrain.tools.pointer.name },
      ],
    },
    {
      title: groups.terrain,
      rows: TOOL_IDS.filter((id) => id !== 'pointer').map((id) => ({
        keys: letterName(TOOL_LETTERS[id]),
        does: words.terrain.tools[id].name,
      })),
    },
    {
      title: groups.objects,
      rows: [
        { keys: both(letterName(SINGLE_LETTER), letterName(BRUSH_LETTER)), does: does.place },
        { keys: inputs.drag, does: does.squad },
        { keys: inputs.drag, does: does.run },
        { keys: objectKey('erase'), does: words.objects.tools.erase },
        { keys: both(VARIANT_KEY, plus(SHIFT, VARIANT_KEY)), does: does.variant },
      ],
    },
    {
      title: groups.selection,
      rows: [
        scoped(inputs.drag, does.frame, 'terrain', 'objects'),
        scoped(plus(SHIFT, inputs.click), does.addRemove, 'objects'),
        scoped(inputs.doubleClick, does.selectRun, 'objects'),
        scoped(ctrlName(CLIPBOARD_LETTERS.all), does.all, 'terrain', 'objects'),
        scoped(
          both(
            ctrlName(CLIPBOARD_LETTERS.copy),
            ctrlName(CLIPBOARD_LETTERS.cut),
            ctrlName(CLIPBOARD_LETTERS.paste),
          ),
          does.clipboard,
          'terrain',
          'objects',
        ),
        scoped(ctrlName(CLIPBOARD_LETTERS.duplicate), does.duplicate, 'objects'),
        scoped(both(...REMOVE_KEYS), does.remove, 'objects'),
        scoped(REGION_KEYS.move, does.move, 'terrain'),
        scoped(both(REGION_KEYS.mirrorX, REGION_KEYS.mirrorY), does.mirror, 'terrain'),
        scoped(both(REGION_KEYS.halfTurn, REGION_KEYS.quarterTurn), does.turn, 'terrain'),
      ],
    },
    {
      title: groups.lists,
      rows: [
        scoped(ctrlName(ALL_RULES_LETTER), does.allRules, 'rules'),
        scoped(both(plus(CTRL, inputs.click), plus(SHIFT, inputs.click)), does.pickRules, 'rules'),
        scoped(plus(SHIFT, inputs.arrows), does.stepRules, 'rules'),
        scoped(inputs.drag, does.dragRules, 'rules'),
        scoped(plus(ALT, inputs.arrows), does.shiftRules, 'rules'),
        scoped(plus(ALT, inputs.arrows), does.shiftRuleLine, 'rules'),
        scoped(inputs.drag, does.dragRuleLine, 'rules'),
        scoped(plus(CTRL, inputs.click), does.followSlot, 'rules', 'players'),
        scoped(ctrlName(DUPLICATE_RULES_LETTER), does.duplicateRules, 'rules'),
        scoped(RULE_DELETE_KEY, does.removeRule, 'rules'),
        scoped(RENAME_KEY, does.renameFolder, 'rules'),
        scoped(both(MOVE_ARROWS.up, MOVE_ARROWS.down), does.walkPlayers, 'players'),
        scoped(both(ENTER, INTO_ARROW), does.intoPlayer, 'players'),
        scoped(both(ESC_NAME, OUT_ARROW), does.backToPlayers, 'players'),
        scoped(plus(ALT, inputs.arrows), does.shiftPlanLine, 'players'),
        scoped(both(TAB, plus(SHIFT, TAB)), does.nextCell, 'texts'),
        scoped(both(ENTER, plus(SHIFT, ENTER)), does.enterCell, 'texts'),
        scoped(plus(CTRL, inputs.arrows), does.moveCell, 'texts'),
      ],
    },
    {
      title: groups.editing,
      rows: [
        { keys: ctrlName(UNDO_LETTER), does: does.undo },
        { keys: both(plus(CTRL, SHIFT, letterName(UNDO_LETTER)), ctrlName(REDO_LETTER)), does: does.redo },
        { keys: `${FIRST_STAGE_DIGIT}-${LAST_STAGE_DIGIT}`, does: formatMessage(does.stage, stages) },
        { keys: ctrlName(SEARCH_LETTER), does: does.search },
      ],
    },
    {
      title: groups.saving,
      rows: [
        { keys: ctrlName(SAVE_LETTER), does: does.save },
        { keys: PLAY_KEY, does: does.play },
        { keys: both(PROBLEM_KEY, plus(SHIFT, PROBLEM_KEY)), does: does.problems },
      ],
    },
  ];
}

function heading(title: string): HTMLElement {
  const part = element('h3', 'on-section');
  write(part, title);
  return part;
}

function groupTable({ title, rows }: ShortcutGroup): HTMLElement {
  const group = element('section', 'editor-help__group');
  const body = element('tbody', '');
  for (const row of rows) {
    const line = element('tr', '');
    const keys = element('th', '');
    keys.setAttribute('scope', 'row');
    const chords = typeof row.keys === 'string' ? [row.keys] : row.keys;
    for (const [index, chord] of chords.entries()) {
      if (index > 0) keys.append(element('span', 'editor-keys__or', CHORD_SEPARATOR));
      const key = element('kbd', 'on-key');
      write(key, chord);
      keys.append(key);
    }
    const does = element('td', '');
    write(does, row.does);
    line.append(keys, does);
    body.append(line);
  }
  const table = element('table', 'editor-keys');
  table.append(body);
  group.append(heading(title), table);
  return group;
}

/** Shows of `rows` those that hold every word of `query`, and answers how many it shows. */
function showMatching(rows: Iterable<HTMLElement>, query: string): number {
  const words = searchWords(query);
  let shown = 0;
  for (const row of rows) {
    const found = findsWords(row.textContent ?? '', words);
    setHidden(row, !found);
    if (found) shown++;
  }
  return shown;
}

/** Fill the help popover (F1): a field that narrows it to the rows holding the words typed, the
 *  shortcuts, then the few facts an author cannot see on the screen.
 *  `clean` and `seeThrough` are the clean and the see-through view's keys as the player bound them;
 *  `desktop` adds what holds only in the desktop game; `resized` hears that a filter changed its height. */
export function fillHelp(
  body: HTMLElement,
  words: EditorMessages,
  clean = CLEAN_VIEW_BINDING,
  seeThrough = SEE_THROUGH_BINDING,
  desktop = false,
  resized: () => void = () => undefined,
): void {
  const own = words.help;
  const groups = shortcutGroups(words, clean, seeThrough).map(groupTable);
  const shortcuts = element('div', 'editor-help__shortcuts');
  shortcuts.append(...groups);
  const notes = element('ul', 'editor-help__notes');
  const tokens = {
    save: ctrlName(SAVE_LETTER),
    seconds: CHECK_SECONDS,
    lobby: lobbySeatNumber(0),
    library: words.shell.library,
    repeat: words.rules.opened.repeat,
    versions: words.versions.open,
    kept: KEPT_AUTO_VERSIONS,
    showFolder: words.library.action.showFolder,
    filmSpace: MAX_MAP_FILM_BYTES / MIB,
  };
  for (const note of NOTES) {
    if (!desktop && DESKTOP_NOTES.has(note)) continue;
    const point = element('li', '');
    write(point, formatMessage(own.notes[note], tokens));
    notes.append(point);
  }
  const notesHeading = heading(own.goodToKnow);
  const none = element('p', 'editor-help__none');
  write(none, own.noMatch);
  const search = createSearchField(
    { placeholder: own.search, label: own.searchLabel, tip: '' },
    'editor-help__search',
    () => {
      const query = search.input.value;
      let shown = 0;
      for (const group of groups) {
        const rows = showMatching(group.querySelectorAll<HTMLElement>('tr'), query);
        setHidden(group, rows === 0);
        shown += rows;
      }
      const points = showMatching(notes.querySelectorAll<HTMLElement>('li'), query);
      setHidden(notesHeading, points === 0);
      setHidden(none, shown + points > 0);
      resized();
    },
    // Esc in the empty field keeps the keyboard in the popover, which its owner then closes.
    () => body.focus(),
  );
  setHidden(none, true);
  const rows = element('div', 'editor-help__rows');
  rows.append(shortcuts, notesHeading, notes, none);
  body.append(search.element, rows);
}
