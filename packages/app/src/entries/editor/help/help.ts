import { STAGES, type StageId } from '@open-northland/editor/model';
import { button, element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';
import { menuButton } from '../shell/menu-button.js';
import { createTabRow } from '../shell/tab-row.js';
import { CHECK_SECONDS } from '../stages/rules/reading.js';
import { EDITOR_ZOOM_RANGE } from '../view/camera.js';
import './help.css';

/** The help's pages, in the order of their tabs. */
const HELP_PAGES = ['controls', 'stages', 'maps', 'rules'] as const;
type HelpPage = (typeof HELP_PAGES)[number];
const NO_COUNTS: Readonly<Record<HelpPage, null>> = { controls: null, stages: null, maps: null, rules: null };

type HelpWords = EditorMessages['help'];
type HelpRow = keyof HelpWords['rows'];
/** The help's tables (UI.md "Mouse", "Keyboard"): only what the editor does today. */
const MOUSE_ROWS: readonly HelpRow[] = [
  'left',
  'cancel',
  'selectDrag',
  'shiftClick',
  'jump',
  'drag',
  'edge',
  'wheel',
  'pick',
  'minimap',
];
const KEY_ROWS: readonly HelpRow[] = [
  'undo',
  'save',
  'clipboard',
  'remove',
  'brush',
  'letters',
  'arrows',
  'zoom',
  'flat',
  'pane',
  'help',
  'play',
  'problems',
  'escape',
];
/** A zoom scale as the help prints it, in percent. */
const PERCENT = 100;
/** What the rows name of the editor's own numbers: the wheel's zoom range. */
const ROW_NUMBERS = {
  least: Math.round(EDITOR_ZOOM_RANGE.min * PERCENT),
  most: Math.round(EDITOR_ZOOM_RANGE.max * PERCENT),
};
/** The sections of „Mapy i gra”, in their order. */
const MAP_SECTIONS: readonly (keyof HelpWords['maps'])[] = ['library', 'saving', 'files', 'subMaps', 'play'];
/** The points of „Jak działają reguły” after the first, the checks' cadence (RULES.md "How rules run"). */
const RULE_POINTS = ['fires', 'once', 'clock', 'levels'] as const;

function table(words: HelpWords, rows: readonly HelpRow[]): HTMLElement {
  const body = element('tbody', '');
  for (const row of rows) {
    const line = element('tr', '');
    const keys = element('th', '');
    keys.setAttribute('scope', 'row');
    const key = element('kbd', 'on-key');
    write(key, words.rows[row].keys);
    keys.append(key);
    const does = element('td', '');
    write(does, formatMessage(words.rows[row].does, ROW_NUMBERS));
    line.append(keys, does);
    body.append(line);
  }
  const keyTable = element('table', 'editor-keys');
  keyTable.append(body);
  return keyTable;
}

function heading(title: string): HTMLElement {
  const part = element('h3', 'on-section');
  write(part, title);
  return part;
}

function paragraph(text: string, className = ''): HTMLElement {
  const line = element('p', className);
  write(line, text);
  return line;
}

function controlsPage(words: HelpWords): HTMLElement[] {
  return [
    heading(words.mouse),
    table(words, MOUSE_ROWS),
    heading(words.keys),
    table(words, KEY_ROWS),
    paragraph(words.note, 'editor-note'),
  ];
}

function stagesPage(words: EditorMessages): HTMLElement[] {
  const list = element('dl', 'editor-help__stages');
  for (const stage of STAGES) {
    const name = element('dt', '');
    write(name, words[stage].name);
    const does = element('dd', '');
    write(does, words.help.stages[stage]);
    list.append(name, does);
  }
  return [paragraph(words.help.stagesIntro), list];
}

function mapsPage(words: HelpWords): HTMLElement[] {
  return MAP_SECTIONS.flatMap((part) => [heading(words.maps[part].title), paragraph(words.maps[part].text)]);
}

function rulesPage(words: HelpWords): HTMLElement[] {
  const points = element('ol', 'editor-help__points');
  const checks = pluralForm(CHECK_SECONDS, words.rules.checks, bcp47Tag());
  for (const text of [
    formatMessage(checks, { count: CHECK_SECONDS }),
    ...RULE_POINTS.map((point) => words.rules[point]),
  ]) {
    const point = element('li', '');
    write(point, text);
    points.append(point);
  }
  return [points, paragraph(words.rules.tryOut, 'editor-note')];
}

export interface HelpDeps {
  readonly words: EditorMessages;
  /** „Pokaż wskazówki etapów”. */
  readonly showHints: () => void;
  /** „Otwórz Wiedzę”. */
  readonly openKnowledge: () => void;
  /** „Wróć do menu”. */
  readonly leave: () => void;
}

/** The help popover's pages (F1). */
export interface HelpPages {
  /** Turn to the page the help opens on at `stage`: how rules run on Reguły, else the mouse and keys. */
  openAt(stage: StageId): void;
}

/** Fill the help popover: its row of pages, the page shown, and the help's ways on below them. */
export function fillHelp(body: HTMLElement, deps: HelpDeps): HelpPages {
  const { words } = deps;
  const own = words.help;
  const contents: Readonly<Record<HelpPage, HTMLElement[]>> = {
    controls: controlsPage(own),
    stages: stagesPage(words),
    maps: mapsPage(own),
    rules: rulesPage(own),
  };
  const pages = HELP_PAGES.map((id) => {
    const page = element('section', 'editor-help__page');
    page.setAttribute('role', 'tabpanel');
    page.setAttribute('aria-label', own.pages[id]);
    page.append(...contents[id]);
    return { id, page };
  });
  const turn = (to: HelpPage): void => {
    tabs.update(to, NO_COUNTS);
    for (const { id, page } of pages) setHidden(page, id !== to);
  };
  const tabs = createTabRow(HELP_PAGES, own.pages, own.pagesLabel, turn);
  const ways = element('div', 'editor-help__ways');
  const hints = button('on-button');
  write(hints, own.showHints);
  hints.addEventListener('click', deps.showHints);
  const knowledge = button('on-button');
  write(knowledge, own.openKnowledge);
  knowledge.addEventListener('click', deps.openKnowledge);
  ways.append(hints, knowledge, menuButton(deps.leave));
  // The pages share one place, so the popover keeps the tallest one's size whichever shows.
  const shelf = element('div', 'editor-help__pages');
  shelf.append(...pages.map(({ page }) => page));
  body.append(tabs.element, shelf, ways);
  turn('controls');
  return { openAt: (stage) => turn(stage === 'rules' ? 'rules' : 'controls') };
}
