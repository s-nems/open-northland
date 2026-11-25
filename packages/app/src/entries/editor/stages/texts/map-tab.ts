import { type Language, MUSIC_TYPE_LIMIT } from '@open-northland/data';
import { MAX_AUTHOR_CHARS, type MetaDocument } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { metaWords, type TextWords } from '@open-northland/editor/texts';
import { element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import {
  type DropdownChoice,
  type DropdownHandle,
  dropdownControl,
} from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../i18n/index.js';
import { hasHiddenCharacters, shownMapText } from '../../shell/map-text.js';
import type { RowContext } from './row-words.js';

/** The longest map name and description the editor offers, editor design values (UI.md "Tab „Mapa”");
 *  the format holds longer ones, which a converted map keeps. */
export const OFFERED_NAME_CHARS = 40;
export const OFFERED_DESCRIPTION_CHARS = 240;
const DESCRIPTION_ROWS = 3;
/** The music select's choice of no piece. */
const NO_MUSIC = 'none';

/** A text of the tab that has translations. */
export type MapTabText = 'title' | 'description';

export interface MapTabView {
  readonly kind: MetaDocument['kind'];
  readonly required: Language;
  readonly beside: Language | null;
  readonly name: TextWords;
  readonly description: TextWords;
  /** The tag „do sprawdzenia” of the second language's name and description, or null. */
  readonly stale: Readonly<Record<MapTabText, { readonly text: string; readonly tip: string } | null>>;
  /** A shown language of the text holds characters a field hides. */
  readonly hidden: Readonly<Record<MapTabText, boolean>>;
  readonly author: string;
  readonly music: number | null;
  /** „Tak zobaczy ją gracz”: the name, the line under it, and the description or null. */
  readonly card: { readonly name: string; readonly line: string; readonly description: string | null };
}

export interface MapTabEvents {
  text(field: MapTabText, language: Language, value: string): void;
  author(value: string): void;
  music(piece: number | null): void;
}

export interface MapTab {
  readonly element: HTMLElement;
  show(view: MapTabView): void;
  /** Put the keyboard on a text's field in `language`. */
  focus(field: MapTabText, language: Language): void;
}

/** One text with its translation beside it: the required language's field and the second one's. */
interface FieldPair {
  readonly root: HTMLElement;
  readonly fields: readonly [HTMLInputElement | HTMLTextAreaElement, HTMLInputElement | HTMLTextAreaElement];
  readonly tags: readonly [HTMLElement, HTMLElement];
  readonly second: HTMLElement;
  readonly stale: HTMLElement;
  readonly hidden: HTMLElement;
}

/**
 * The tab „Mapa” (UI.md "Tab „Mapa”"): the map's kind, its name and description with their
 * translations, its picture, author and music, and beside them the card „Tak zobaczy ją gracz”. A
 * field commits when it is left; a field that holds the keyboard keeps what the author typed while the
 * rest follows the map. A skirmish shows only name, description and picture and folds the rest.
 */
export function createMapTab(
  words: EditorMessages['texts'],
  names: Readonly<Record<Language, string>>,
  events: MapTabEvents,
): MapTab {
  const map = words.map;
  const root = element('div', 'editor-texts__scrollbox editor-texts__map');
  const form = element('section', 'editor-texts__form');
  const aside = element('aside', 'editor-texts__aside');
  root.append(form, aside);

  const heading = (text: string): HTMLElement => {
    const node = element('h3', 'on-section');
    write(node, text);
    return node;
  };
  const note = (text: string): HTMLElement => {
    const node = element('p', 'editor-note');
    write(node, text);
    return node;
  };

  const kind = element('p', 'editor-texts__kindline');
  let language: { required: Language; beside: Language | null } = { required: 'pol', beside: null };

  const pair = (field: MapTabText, label: string, multiline: boolean, max: number): FieldPair => {
    const make = (at: 0 | 1): HTMLInputElement | HTMLTextAreaElement => {
      const control = multiline
        ? element('textarea', 'editor-texts__field')
        : quietTextField(element('input', 'editor-texts__field'));
      if (control instanceof HTMLTextAreaElement) control.rows = DESCRIPTION_ROWS;
      control.maxLength = max;
      control.spellcheck = false;
      control.addEventListener('change', () => {
        const target = at === 0 ? language.required : language.beside;
        if (target !== null) events.text(field, target, control.value);
      });
      return control;
    };
    const root = element('div', 'editor-texts__pair');
    const caption = element('span', 'editor-texts__caption');
    write(caption, label);
    const fields = [make(0), make(1)] as const;
    const tags = [element('span', 'editor-texts__tag'), element('span', 'editor-texts__tag')] as const;
    const first = element('label', 'editor-texts__pairfield');
    first.append(tags[0], fields[0]);
    const second = element('label', 'editor-texts__pairfield');
    const stale = element('span', 'editor-texts__stale');
    second.append(tags[1], fields[1], stale);
    const hidden = element('p', 'editor-note editor-texts__hiddennote');
    write(hidden, words.table.hiddenCharactersTip);
    root.append(caption, first, second, hidden);
    return { root, fields, tags, second, stale, hidden };
  };
  const name = pair('title', map.name, false, OFFERED_NAME_CHARS);
  const description = pair(
    'description',
    formatMessage(map.description, { count: OFFERED_DESCRIPTION_CHARS }),
    true,
    OFFERED_DESCRIPTION_CHARS,
  );
  description.fields[0].placeholder = map.descriptionPlaceholder;

  const author = quietTextField(element('input', 'editor-texts__field'));
  author.maxLength = MAX_AUTHOR_CHARS;
  author.placeholder = map.authorPlaceholder;
  author.addEventListener('change', () => events.author(author.value));
  const authorField = element('label', 'editor-texts__single');
  const authorCaption = element('span', 'editor-texts__caption');
  write(authorCaption, map.author);
  authorField.append(authorCaption, author);

  type MusicChoice = typeof NO_MUSIC | `${number}`;
  const musicEntries: DropdownChoice<MusicChoice>[] = [
    { id: NO_MUSIC, label: map.musicNone },
    ...Array.from({ length: MUSIC_TYPE_LIMIT }, (_, piece) => ({
      id: `${piece}` as const,
      label: formatMessage(map.musicPiece, { number: piece }),
    })),
  ];
  const music: DropdownHandle<MusicChoice> = dropdownControl({
    label: map.music,
    className: 'on-res-select',
    entries: musicEntries,
    active: NO_MUSIC,
    onPick: (id) => events.music(id === NO_MUSIC ? null : Number(id)),
  });
  music.root.classList.add('on-res-field');
  const musicField = element('div', 'editor-texts__single');
  const musicCaption = element('span', 'editor-texts__caption');
  write(musicCaption, map.music);
  musicField.append(musicCaption, music.root);

  const more = element('div', 'editor-texts__more');
  more.append(authorField, musicField);
  const enough = note(map.enough);
  enough.classList.add('editor-texts__enough');
  const fold = element('details', 'editor-texts__fold');
  const foldTitle = element('summary', '');
  write(foldTitle, map.authorMusic);
  fold.append(foldTitle);
  const moreHeading = heading(map.authorMusic);
  moreHeading.classList.add('editor-texts__moreheading');

  form.append(
    heading(map.kind),
    kind,
    note(map.kindNotBuilt),
    heading(map.listing),
    name.root,
    description.root,
    heading(map.picture),
    note(map.pictureNotBuilt),
    enough,
    fold,
    moreHeading,
  );

  const card = element('div', 'editor-texts__card');
  const cardName = element('h4', 'editor-maptext');
  const cardLine = element('p', 'editor-texts__cardline editor-maptext');
  const cardText = element('p', 'editor-texts__cardtext editor-maptext');
  card.append(cardName, cardLine, cardText);
  aside.append(heading(map.card), card, note(map.cardNote));

  const setField = (control: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    if (document.activeElement !== control && control.value !== value) control.value = value;
  };
  const showPair = (
    shown: FieldPair,
    words: TextWords,
    label: string,
    stale: MapTabView['stale'][MapTabText],
    hidden: boolean,
  ): void => {
    const { required, beside } = language;
    setHidden(shown.hidden, !hidden);
    write(shown.tags[0], names[required]);
    setField(shown.fields[0], words[required] ?? '');
    setAttribute(
      shown.fields[0],
      'aria-label',
      formatMessage(map.fieldLabel, { field: label, language: names[required] }),
    );
    setHidden(shown.second, beside === null);
    if (beside === null) return;
    write(shown.tags[1], names[beside]);
    setField(shown.fields[1], words[beside] ?? '');
    shown.fields[1].placeholder = map.untranslated;
    setAttribute(
      shown.fields[1],
      'aria-label',
      formatMessage(map.fieldLabel, { field: label, language: names[beside] }),
    );
    setHidden(shown.stale, stale === null);
    write(shown.stale, stale?.text ?? '');
    setTip(shown.stale, stale?.tip ?? '');
  };

  return {
    element: root,
    show(view) {
      language = { required: view.required, beside: view.beside };
      write(kind, map.kinds[view.kind]);
      showPair(name, view.name, words.kinds.mapName, view.stale.title, view.hidden.title);
      showPair(
        description,
        view.description,
        words.kinds.mapDescription,
        view.stale.description,
        view.hidden.description,
      );
      setField(author, view.author);
      music.setActive(view.music === null ? NO_MUSIC : `${view.music}`);
      // A skirmish needs nothing more than name, description and picture: the rest folds away.
      const skirmish = view.kind === 'skirmish';
      setHidden(enough, !skirmish);
      setHidden(fold, !skirmish);
      setHidden(moreHeading, skirmish);
      if (skirmish && more.parentElement !== fold) fold.append(more);
      else if (!skirmish && more.parentElement !== form) moreHeading.after(more);
      write(cardName, shownMapText(view.card.name));
      write(cardLine, shownMapText(view.card.line));
      write(
        cardText,
        view.card.description === null ? map.noDescription : shownMapText(view.card.description),
      );
      cardText.dataset.empty = String(view.card.description === null);
    },
    focus(field, target) {
      const shown = field === 'title' ? name : description;
      const control = target === language.required ? shown.fields[0] : shown.fields[1];
      control.focus();
    },
  };
}

/** The tab's view of the map as it stands: its texts, the session's second language with the marks
 *  „do sprawdzenia” of its translations, and the card. */
export function mapTabView(model: MapModel, context: RowContext): MapTabView {
  const { words, names, required, beside, stale, localeTag } = context;
  const { map, table } = words;
  const meta = model.meta;
  const title = metaWords(meta, 'title');
  const description = metaWords(meta, 'description');
  const { width, height } = model.main.terrain;
  const players = model.main.script.seats.filter((seat) => seat.type !== 'none').length;
  const line = [
    map.kinds[meta.kind],
    formatMessage(map.size, { width, height }),
    formatMessage(pluralForm(players, map.players, localeTag), { count: players }),
    ...(meta.author === undefined ? [] : [formatMessage(map.by, { name: meta.author.name })]),
  ].join(map.metaJoiner);
  const holdsHidden = (text: TextWords): boolean =>
    [required, beside].some((each) => each !== null && hasHiddenCharacters(text[each] ?? ''));
  const staleTag = (key: MapTabText, text: TextWords) =>
    beside !== null && text[beside] !== undefined && stale.isStale(key, beside, text[required])
      ? { text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[required] }) }
      : null;
  return {
    kind: meta.kind,
    required,
    beside,
    name: title,
    description,
    stale: { title: staleTag('title', title), description: staleTag('description', description) },
    hidden: { title: holdsHidden(title), description: holdsHidden(description) },
    author: meta.author?.name ?? '',
    music: meta.listing.music ?? null,
    card: {
      name: title[required] ?? Object.values(title)[0] ?? '',
      line,
      description: description[required] ?? null,
    },
  };
}
