import { lobbySeatNumber } from '../../../content/map/refusal-text.js';
import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import {
  FLAT_VIEW_LETTER,
  HELP_KEY,
  PLAY_KEY,
  PROBLEM_KEY,
  REDO_LETTER,
  SAVE_LETTER,
  UNDO_LETTER,
} from '../shell/keys.js';
import {
  BRUSH_LETTER,
  LARGER_KEY,
  TOOLS as OBJECT_TOOLS,
  REMOVE_KEYS,
  SINGLE_LETTER,
  SMALLER_KEY,
  VARIANT_KEY,
} from '../stages/objects/stage.js';
import { CHECK_SECONDS } from '../stages/rules/reading.js';
import { KEY_NAMES as REGION_KEYS } from '../stages/terrain/region/region-tool.js';
import { TOOL_IDS, TOOL_LETTERS } from '../stages/terrain/tools.js';
import { ACTUAL_SIZE_KEY, EDITOR_ZOOM_RANGE, ZOOM_IN_KEYS, ZOOM_OUT_KEYS } from '../view/camera.js';
import './help.css';

/** A zoom scale as the help prints it, in percent. */
const PERCENT = 100;
const CTRL = 'Ctrl';
const SHIFT = 'Shift';
const ALT = 'Alt';
/** The points of „Jak to działa”, in their order. */
const NOTES = [
  'stroke',
  'saved',
  'firstSave',
  'play',
  'check',
  'seats',
  'rules',
  'once',
  'clock',
  'clipboard',
  'mac',
] as const;

interface Shortcut {
  readonly keys: string;
  readonly does: string;
}

interface ShortcutGroup {
  readonly title: string;
  readonly rows: readonly Shortcut[];
}

const both = (...keys: readonly string[]): string => keys.join(', ');
const plus = (...keys: readonly string[]): string => keys.join(' + ');
const letter = (key: string): string => key.toUpperCase();
const ctrl = (key: string): string => plus(CTRL, letter(key));

function objectKey(id: (typeof OBJECT_TOOLS)[number]['id']): string {
  return OBJECT_TOOLS.find((tool) => tool.id === id)?.key ?? '';
}

/** The shortcut table, its keys read from the code that binds them. */
function shortcutGroups(words: EditorMessages): readonly ShortcutGroup[] {
  const { groups, inputs, does } = words.help;
  const mouse = words.shell.mouse;
  const zoom = {
    least: Math.round(EDITOR_ZOOM_RANGE.min * PERCENT),
    most: Math.round(EDITOR_ZOOM_RANGE.max * PERCENT),
  };
  return [
    {
      title: groups.view,
      rows: [
        { keys: mouse.wheel, does: formatMessage(does.zoom, zoom) },
        { keys: plus(ALT, mouse.wheel), does: does.wheelBrush },
        { keys: both(mouse.middle, plus(mouse.space, mouse.left)), does: does.grab },
        { keys: both(inputs.arrows, inputs.edge), does: does.pan },
        {
          keys: both(plus(CTRL, ZOOM_IN_KEYS[0] ?? ''), plus(CTRL, ZOOM_OUT_KEYS[0] ?? '')),
          does: does.zoomKeys,
        },
        { keys: plus(CTRL, ACTUAL_SIZE_KEY), does: does.actualSize },
        { keys: inputs.minimap, does: does.minimap },
        { keys: letter(FLAT_VIEW_LETTER), does: does.flat },
      ],
    },
    {
      title: groups.tools,
      rows: [
        { keys: mouse.left, does: does.use },
        { keys: mouse.right, does: does.opposite },
        { keys: REGION_KEYS.deselect, does: does.putDown },
        { keys: plus(ALT, mouse.left), does: does.pick },
        { keys: both(SMALLER_KEY, LARGER_KEY), does: does.brush },
        { keys: letter(TOOL_LETTERS.pointer), does: words.terrain.tools.pointer.name },
      ],
    },
    {
      title: groups.terrain,
      rows: TOOL_IDS.filter((id) => id !== 'pointer').map((id) => ({
        keys: letter(TOOL_LETTERS[id]),
        does: words.terrain.tools[id].name,
      })),
    },
    {
      title: groups.objects,
      rows: [
        { keys: both(letter(SINGLE_LETTER), letter(BRUSH_LETTER)), does: does.place },
        { keys: objectKey('erase'), does: words.objects.tools.erase },
        { keys: both(VARIANT_KEY, plus(SHIFT, VARIANT_KEY)), does: does.variant },
      ],
    },
    {
      title: groups.selection,
      rows: [
        { keys: inputs.drag, does: does.frame },
        { keys: plus(SHIFT, inputs.click), does: does.addRemove },
        { keys: both(REGION_KEYS.copy, REGION_KEYS.cut, REGION_KEYS.paste), does: does.clipboard },
        { keys: REGION_KEYS.move, does: does.move },
        { keys: both(REGION_KEYS.mirrorX, REGION_KEYS.mirrorY), does: does.mirror },
        { keys: both(REGION_KEYS.halfTurn, REGION_KEYS.quarterTurn), does: does.turn },
      ],
    },
    {
      title: groups.editing,
      rows: [
        { keys: ctrl(UNDO_LETTER), does: does.undo },
        { keys: both(plus(CTRL, SHIFT, letter(UNDO_LETTER)), ctrl(REDO_LETTER)), does: does.redo },
        { keys: both(...REMOVE_KEYS), does: does.remove },
      ],
    },
    {
      title: groups.saving,
      rows: [
        { keys: ctrl(SAVE_LETTER), does: does.save },
        { keys: PLAY_KEY, does: does.play },
        { keys: both(PROBLEM_KEY, plus(SHIFT, PROBLEM_KEY)), does: does.problems },
        { keys: HELP_KEY, does: does.help },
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
    const key = element('kbd', 'on-key');
    write(key, row.keys);
    keys.append(key);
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

/** Fill the help popover (F1): the shortcuts, then the few facts an author cannot see on the screen. */
export function fillHelp(body: HTMLElement, words: EditorMessages): void {
  const own = words.help;
  const shortcuts = element('div', 'editor-help__shortcuts');
  shortcuts.append(...shortcutGroups(words).map(groupTable));
  const notes = element('ul', 'editor-help__notes');
  const tokens = {
    save: ctrl(SAVE_LETTER),
    seconds: CHECK_SECONDS,
    lobby: lobbySeatNumber(0),
    library: words.shell.library,
    play: words.shell.play.label,
    confirm: words.shell.play.start.confirm,
    check: words.check.name,
    repeat: words.rules.opened.repeat,
  };
  for (const note of NOTES) {
    const point = element('li', '');
    write(point, formatMessage(own.notes[note], tokens));
    notes.append(point);
  }
  body.append(shortcuts, heading(own.how), notes);
}
