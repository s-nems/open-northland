import { type Language, MUSIC_TYPE_LIMIT } from '@open-northland/data';
import { MAX_AUTHOR_CHARS, type MetaDocument } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { metaWords, type TextWords } from '@open-northland/editor/texts';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import {
  type DropdownChoice,
  type DropdownHandle,
  dropdownControl,
} from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../i18n/index.js';
import { createPreviewButtons, type GameSoundPlayer, musicStem } from '../../shell/game-sound.js';
import { hasHiddenCharacters, shownMapText } from '../../shell/map-text.js';
import { showStored } from '../../shell/stored-text.js';
import { createFieldPair, textField } from './field-pair.js';
import type { RowContext } from './row-words.js';

/** The longest map name and description the editor offers, editor design values;
 *  the format holds longer ones, which a converted map keeps. */
export const OFFERED_NAME_CHARS = 40;
export const OFFERED_DESCRIPTION_CHARS = 240;
const DESCRIPTION_ROWS = 5;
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
  /** „Tak zobaczy ją gracz”: the map's picture, the name, the line under it, and the description or
   *  null; the picture is the URL of the menu picture, null without one. */
  readonly card: {
    readonly picture: string | null;
    readonly name: string;
    readonly line: string;
    readonly description: string | null;
  };
}

/** The kinds of map in the order „Rodzaj mapy” offers them. */
const KINDS: readonly MetaDocument['kind'][] = ['skirmish', 'scenario'];

export interface MapTabEvents {
  /** The author chose the other kind, which asks before it changes anything. */
  kind(kind: MetaDocument['kind']): void;
  text(field: MapTabText, language: Language, value: string): void;
  author(value: string): void;
  music(piece: number | null): void;
}

export interface MapTab {
  readonly element: HTMLElement;
  show(view: MapTabView): void;
  /** Put the keyboard on a text's field in `language`. */
  focus(field: MapTabText, language: Language): void;
  dispose(): void;
}

/** The game's sounds as the tab plays its music piece: the player and the words of its button. */
export interface MapTabSounds {
  readonly player: GameSoundPlayer;
  readonly words: EditorMessages['shell']['preview'];
}

/**
 * The tab „Mapa”: „Rodzaj mapy”, whose other kind asks before it changes the map,
 * with the kind's sentence from „Nowa mapa”; the map's name and description with their
 * translations, its picture, author and music, and beside them the card „Tak zobaczy ją gracz”. A
 * field commits when it is left; a field that holds the keyboard keeps what the author typed while the
 * rest follows the map. A skirmish shows only name, description and picture and folds the rest. The
 * chosen music piece plays from its button, and stops once another piece is chosen.
 */
export function createMapTab(
  words: EditorMessages['texts'],
  kinds: EditorMessages['first']['newMap']['kinds'],
  names: Readonly<Record<Language, string>>,
  events: MapTabEvents,
  pictureSlot: HTMLElement,
  sounds: MapTabSounds,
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

  const kindChoice = element('div', 'on-segmented editor-texts__kind');
  kindChoice.setAttribute('role', 'group');
  kindChoice.setAttribute('aria-label', map.kind);
  const kindButtons = KINDS.map((each) => {
    const press = button('');
    write(press, kinds[each].name);
    setTip(press, kinds[each].note);
    press.addEventListener('click', () => {
      if (shownView !== null && shownView.kind !== each) events.kind(each);
    });
    kindChoice.append(press);
    return { each, press };
  });
  const kindNote = note('');
  /** The view last shown, whose author a field takes back after its commit and on Esc. */
  let shownView: MapTabView | null = null;

  const pair = (which: MapTabText, caption: string, kindName: string, rows: number | null, max: number) =>
    createFieldPair({
      words,
      names,
      caption,
      kind: kindName,
      rows,
      max,
      commit(language, value) {
        events.text(which, language, value);
      },
    });
  const name = pair('title', map.name, words.kinds.mapName, null, OFFERED_NAME_CHARS);
  const description = pair(
    'description',
    formatMessage(map.description, { count: OFFERED_DESCRIPTION_CHARS }),
    words.kinds.mapDescription,
    DESCRIPTION_ROWS,
    OFFERED_DESCRIPTION_CHARS,
  );
  description.fields[0].placeholder = map.descriptionPlaceholder;

  const { control: author, counter: authorCounter } = textField(
    quietTextField(element('input', 'editor-textfield editor-texts__field')),
    words,
    MAX_AUTHOR_CHARS,
    () => shownView?.author ?? '',
    (value) => {
      events.author(value);
    },
  );
  author.placeholder = map.authorPlaceholder;
  const authorField = element('label', 'editor-texts__single');
  const authorCaption = element('span', 'editor-texts__caption');
  write(authorCaption, map.author);
  authorField.append(authorCaption, author, authorCounter);

  type MusicChoice = typeof NO_MUSIC | `${number}`;
  const pieceName = (piece: number): string => {
    const stem = musicStem(piece);
    return stem === null
      ? formatMessage(map.musicPiece, { number: piece })
      : formatMessage(map.musicNamed, { number: piece, name: stem });
  };
  const pieceEntry = (piece: number): DropdownChoice<MusicChoice> => ({
    id: `${piece}`,
    label: pieceName(piece),
  });
  /** The pieces the game has something to play for; a number without a segment is not offered. */
  const playable = Array.from({ length: MUSIC_TYPE_LIMIT }, (_, piece) => piece).filter(
    (piece) => musicStem(piece) !== null,
  );
  /** The choices, with the map's own piece among them when the game plays nothing for its number. */
  const musicEntriesFor = (chosen: number | null): DropdownChoice<MusicChoice>[] => [
    { id: NO_MUSIC, label: map.musicNone },
    ...(chosen === null || playable.includes(chosen) ? [] : [pieceEntry(chosen)]),
    ...playable.map(pieceEntry),
  ];
  const music: DropdownHandle<MusicChoice> = dropdownControl({
    label: map.music,
    className: 'on-res-select',
    entries: musicEntriesFor(null),
    active: NO_MUSIC,
    onPick: (id) => events.music(id === NO_MUSIC ? null : Number(id)),
  });
  music.root.classList.add('on-res-field');
  const musicFailed = element('p', 'editor-note');
  const previews = createPreviewButtons(sounds.player, sounds.words, musicFailed);
  const listen = previews.button();
  const musicLine = element('span', 'editor-texts__musicline');
  musicLine.append(music.root, listen.element);
  const musicField = element('div', 'editor-texts__single editor-texts__music');
  const musicCaption = element('span', 'editor-texts__caption');
  write(musicCaption, map.music);
  // A number the game gives no piece says so where the author looks, beside its button's reason.
  const musicSilent = note(map.musicNoSegment);
  musicField.append(musicCaption, musicLine, musicSilent, musicFailed);
  /** The piece the button plays, which stops once the map holds another one. */
  let listened: number | null = null;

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
    kindChoice,
    kindNote,
    note(map.kindHint),
    heading(map.listing),
    name.root,
    description.root,
    heading(map.picture),
    pictureSlot,
    note(map.pictureNote),
    enough,
    fold,
    moreHeading,
  );

  const card = element('div', 'editor-texts__card');
  const cardPicture = element('img', 'editor-texts__cardpicture');
  cardPicture.alt = '';
  const cardName = element('h4', 'editor-maptext');
  const cardLine = element('p', 'editor-texts__cardline editor-maptext');
  const cardText = element('p', 'editor-texts__cardtext editor-maptext');
  card.append(cardPicture, cardName, cardLine, cardText);
  aside.append(heading(map.card), card, note(map.cardNote));
  const showCard = (title: string, text: string | null): void => {
    write(cardName, shownMapText(title));
    write(
      cardText,
      text === null || text === '' ? map.noDescription : shownMapText(text, { lineBreaks: true }),
    );
    cardText.dataset.empty = String(text === null || text === '');
  };
  // The card follows what the author types in the required language, before the field commits.
  const followTyping = (): void => {
    const typedName = name.fields[0].value.trim();
    showCard(typedName === '' ? (shownView?.card.name ?? '') : typedName, description.fields[0].value.trim());
  };
  name.fields[0].addEventListener('input', followTyping);
  description.fields[0].addEventListener('input', followTyping);

  return {
    element: root,
    show(view) {
      shownView = view;
      for (const { each, press } of kindButtons)
        setAttribute(press, 'aria-pressed', String(each === view.kind));
      write(kindNote, kinds[view.kind].note);
      const { required, beside } = view;
      name.show({ required, beside, words: view.name, stale: view.stale.title, hidden: view.hidden.title });
      description.show({
        required,
        beside,
        words: view.description,
        stale: view.stale.description,
        hidden: view.hidden.description,
      });
      showStored(author, view.author);
      music.setEntries(musicEntriesFor(view.music));
      music.setActive(view.music === null ? NO_MUSIC : `${view.music}`);
      if (view.music !== listened) sounds.player.stop();
      listened = view.music;
      setHidden(musicSilent, view.music === null || musicStem(view.music) !== null);
      listen.show(
        view.music === null
          ? { sound: null, name: map.musicNone, silent: map.musicNoPiece }
          : {
              sound: { kind: 'music', piece: view.music },
              name: pieceName(view.music),
              silent: map.musicNoSegment,
            },
      );
      // A skirmish needs nothing more than name, description and picture: the rest folds away.
      const skirmish = view.kind === 'skirmish';
      setHidden(enough, !skirmish);
      setHidden(fold, !skirmish);
      setHidden(moreHeading, skirmish);
      if (skirmish && more.parentElement !== fold) fold.append(more);
      else if (!skirmish && more.parentElement !== form) moreHeading.after(more);
      write(cardLine, shownMapText(view.card.line));
      const { picture } = view.card;
      setHidden(cardPicture, picture === null);
      if (picture !== null && cardPicture.getAttribute('src') !== picture) cardPicture.src = picture;
      showCard(view.card.name, view.card.description);
    },
    focus(field, target) {
      (field === 'title' ? name : description).focus(target);
    },
    dispose: () => previews.dispose(),
  };
}

/** The tab's view of the map as it stands: its texts, the session's second language with the marks
 *  „do sprawdzenia” of its translations, and the card with the menu picture at `picture`. */
export function mapTabView(model: MapModel, context: RowContext, picture: string | null): MapTabView {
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
    [required, beside].some(
      (each) => each !== null && hasHiddenCharacters(text[each] ?? '', { lineBreaks: text === description }),
    );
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
      picture,
      name: title[required] ?? Object.values(title)[0] ?? '',
      line,
      description: description[required] ?? null,
    },
  };
}
