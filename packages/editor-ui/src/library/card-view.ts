import { mapVersionText } from '@open-northland/content/map/version-text';
import type { MapsFolderProblem } from '@open-northland/content/map-source/maps-folder';
import { countText, formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, isDisabled, setDisabled, setTip, write } from '@open-northland/ui/parts/dom';
import { iconButton, REMOVING } from '../controls/icon-button.js';
import type { EditorMessages } from '../i18n/index.js';
import { SHELL_GLYPH } from '../shell/glyphs.js';
import { shownMapText } from '../shell/map-text.js';
import { mibText } from '../shell/top/save-view.js';
import type { BinCard, MapCard, UnreadableCard } from './cards.js';
import { folderProblemText } from './folder-problem.js';

type LibraryWords = EditorMessages['library'];

/** The texts a card writes with: the library's words, and the reader's language tag and clock. */
export interface CardWords {
  readonly words: LibraryWords;
  /** How a version changed since its label was given reads: „{label} + zmiany”. */
  readonly versionChanged: string;
  readonly tag: string;
  readonly now: Date;
}

/** What a card's buttons do. */
export interface MapCardActions {
  open(card: MapCard): void;
  /** Unpacks a map played from a zip into a folder of its own and opens it. */
  edit(card: MapCard): void;
  play(card: MapCard): void;
  duplicate(card: MapCard): void;
  exportFile(card: MapCard): void;
  /** The versions panel of the card's map. */
  versions(card: MapCard): void;
  remove(card: MapCard): void;
}

/** What a card's map is in the middle of: a copy, or its file being written. */
export interface CardWork {
  readonly copying: boolean;
  readonly exporting: boolean;
}

/** The instant `at` as a card dates it: the hour of today, the date and hour otherwise. */
function dated(at: number, { words, tag, now }: CardWords): string {
  const when = new Date(at);
  if (when.toDateString() === now.toDateString())
    return formatMessage(words.savedToday, {
      time: new Intl.DateTimeFormat(tag, { timeStyle: 'short' }).format(when),
    });
  return new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' }).format(when);
}

const dayOf = (at: number, tag: string): string =>
  new Intl.DateTimeFormat(tag, { dateStyle: 'medium' }).format(new Date(at));

function line(className: string, text: string): HTMLElement {
  const node = element('p', className);
  write(node, text);
  return node;
}

function heading(name: string | null, words: LibraryWords, version: string | null = null): HTMLElement {
  const title = element('h3', 'editor-card__name');
  write(title, name === null ? words.unnamed : shownMapText(name));
  if (version !== null) {
    const label = element('span', 'editor-card__version');
    write(label, version);
    title.append(' ', label);
  }
  return title;
}

/** A card's button: a refused one keeps its label, says why in its tip, and does nothing. */
function action(
  label: string,
  primary: boolean,
  run: () => void,
  refusal: string | null = null,
): HTMLButtonElement {
  const press = button(primary ? 'on-button on-button--primary' : 'on-button');
  write(press, label);
  if (refusal !== null) {
    setDisabled(press, true);
    setTip(press, refusal);
  }
  press.addEventListener('click', () => {
    if (!isDisabled(press)) run();
  });
  return press;
}

/** A card's lesser action as an icon named `label`: a refused one says why in its tip and does
 *  nothing, and one at `work` is named by what it is doing, pulses and waits. */
function iconAction(
  glyph: string,
  label: string,
  run: () => void,
  state: {
    readonly refusal?: string | null;
    readonly work?: string | null;
    readonly kind?: typeof REMOVING;
  } = {},
): HTMLButtonElement {
  const press = iconButton(glyph, state.work ?? label, state.kind);
  const refusal = state.refusal ?? null;
  if (refusal !== null) setTip(press, refusal);
  const working = (state.work ?? null) !== null;
  if (working) press.setAttribute('aria-busy', 'true');
  if (refusal !== null || working) setDisabled(press, true);
  press.addEventListener('click', () => {
    if (!isDisabled(press)) run();
  });
  return press;
}

/** A map's card: a frame for its picture, which `picture` fills, its name, what it is, its size and
 *  last save, what it copies, what is wrong with it, and „Otwórz”, „Zagraj”, „Powiel”, „Zapisz do
 *  pliku”, „Wersje” and „Usuń”; a map played from a zip says so and offers „Edytuj” and „Zagraj” alone. */
export function mapCardElement(
  card: MapCard,
  text: CardWords,
  { copying, exporting }: CardWork,
  actions: MapCardActions,
  fileWords: EditorMessages['mapFile'],
  picture?: (frame: HTMLElement) => void,
): HTMLElement {
  const { words, tag } = text;
  const whole = element('article', 'editor-card');
  whole.dataset.mapId = card.record.mapId;
  const frame = element('div', 'editor-card__picture');
  picture?.(frame);
  const about = element('div', 'editor-card__facts');
  const head = element('div', 'editor-card__head');
  head.append(frame, about);
  whole.append(head);
  const facts = [
    words.kind[card.kind],
    formatMessage(words.cells, { width: card.width, height: card.height }),
    ...(card.players > 0 ? [countText(words.players, card.players, tag)] : []),
    dated(card.savedAt, text),
    formatMessage(words.size, { size: mibText(card.bytes) }),
  ];
  const version = card.version === null ? null : mapVersionText(card.version, text.versionChanged);
  about.append(heading(card.name, words, version), line('editor-card__line', facts.join(' · ')));
  if (card.copyOf !== null)
    about.append(
      line(
        'editor-card__copy',
        card.copyOf === ''
          ? words.copyOfGone
          : formatMessage(words.copyOf, { name: shownMapText(card.copyOf) }),
      ),
    );
  const broken = card.missing !== null && card.missing.length > 0;
  if (broken) about.append(line('editor-card__problem', words.missing));
  else if (card.draft) about.append(line('editor-card__problem', words.draftLine));
  if (card.zip !== null)
    about.append(line('editor-card__line', formatMessage(words.zipLine, { file: card.zip })));
  const first = element('div', 'editor-card__actions');
  const open =
    card.zip === null
      ? action(words.action.open, true, () => actions.open(card), broken ? words.missing : null)
      : action(words.action.edit, true, () => actions.edit(card));
  // The game refuses a draft; a map that does not open cannot be played either.
  const playRefused = card.draft ? words.playDraft : broken ? words.missing : null;
  const play = action(words.action.play, false, () => actions.play(card), playRefused);
  if (playRefused === null)
    setTip(play, card.zip !== null ? words.playZipTip : card.open ? words.playOpenTip : words.playTip);
  play.prepend(element('span', 'editor-card__glyph', SHELL_GLYPH.play));
  first.append(open, play);
  if (card.zip !== null) {
    whole.append(first);
    return whole;
  }
  const second = element('div', 'editor-card__more');
  const versions = iconAction(SHELL_GLYPH.history, words.action.versions, () => actions.versions(card));
  setTip(versions, words.versionsTip);
  second.append(
    iconAction(SHELL_GLYPH.duplicate, words.action.duplicate, () => actions.duplicate(card), {
      refusal: broken ? words.copyFailed.unreadable : null,
      work: copying ? words.duplicating : null,
    }),
    iconAction(GLYPH.download, words.action.exportFile, () => actions.exportFile(card), {
      refusal: broken ? words.missing : null,
      work: exporting ? fileWords.saving : null,
    }),
    versions,
    iconAction(GLYPH.bin, words.action.remove, () => actions.remove(card), {
      refusal: card.open ? words.removeOpen : null,
      kind: REMOVING,
    }),
  );
  first.append(second);
  whole.append(first);
  return whole;
}

/** What the card of a map kept unread does: „Zapisz do pliku” writes its stored files as they are,
 *  labelled `exporting` while it does, and „Usuń” removes them for good after a question. */
export interface KeptCardActions {
  readonly exportFile: (card: UnreadableCard) => void;
  readonly remove: (card: UnreadableCard) => void;
  readonly exporting: string | null;
}

/** A stored map this build does not read: its name where it carries one, why, and with `actions` the
 *  buttons of a map the store keeps unread. */
export function unreadableCardElement(
  card: UnreadableCard,
  words: LibraryWords,
  actions?: KeptCardActions,
): HTMLElement {
  const root = element('article', 'editor-card editor-card--unreadable');
  root.dataset.mapId = card.mapId;
  root.append(heading(card.name, words), line('editor-card__problem', words.unreadable[card.why]));
  if (actions !== undefined) {
    const row = element('div', 'editor-card__actions editor-card__actions--more');
    row.append(
      iconAction(GLYPH.download, words.action.exportFile, () => actions.exportFile(card), {
        work: actions.exporting,
      }),
      iconAction(GLYPH.bin, words.action.remove, () => actions.remove(card), { kind: REMOVING }),
    );
    root.append(row);
  }
  return root;
}

/** An entry of the desktop's maps folder the game cannot use: its file or folder name, why, and
 *  „Otwórz folder map”, where a person can fix or remove it; the game does neither. */
export function folderProblemCardElement(
  problem: MapsFolderProblem,
  editorWords: EditorMessages,
  showFolder: () => void,
): HTMLElement {
  const words = editorWords.library;
  const root = element('article', 'editor-card editor-card--unreadable');
  root.dataset.entry = problem.name;
  const name = element('h3', 'editor-card__name');
  write(name, problem.name);
  const row = element('div', 'editor-card__actions');
  row.append(action(words.action.showFolder, false, showFolder));
  root.append(
    name,
    line('editor-card__problem', folderProblemText(problem, editorWords)),
    line('editor-card__line', words.folder.untouched),
    row,
  );
  return root;
}

/** A map in the bin: since when, until when, and „Przywróć”. */
export function binCardElement(
  card: BinCard,
  text: CardWords,
  restore: (card: BinCard) => void,
): HTMLElement {
  const { words, tag } = text;
  const root = element('article', 'editor-card editor-card--binned');
  root.dataset.mapId = card.record.mapId;
  const since = formatMessage(words.bin.since, {
    date: dated(card.binnedAt, text),
    until: dayOf(card.leavesAt, tag),
  });
  const actions = element('div', 'editor-card__actions');
  actions.append(action(words.action.restore, true, () => restore(card)));
  root.append(heading(card.name, words), line('editor-card__line', since), actions);
  return root;
}
