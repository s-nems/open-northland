import { type Language, MUSIC_TYPE_LIMIT } from '@open-northland/data';
import { MAX_AUTHOR_CHARS, type SubMapId } from '@open-northland/data/map-format';
import type { EditorDocument, MapModel } from '@open-northland/editor/model';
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
import {
  createPreviewButtons,
  type GameSoundPlayer,
  musicStem,
  type PreviewButton,
} from '../../shell/game-sound.js';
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

/** The music piece of the main map (null) or of sub-map `subMap`, named by its title. */
export interface MapMusic {
  readonly subMap: SubMapId | null;
  readonly name: string;
  readonly piece: number | null;
}

export interface MapTabView {
  readonly kind: EditorDocument['kind'];
  readonly required: Language;
  readonly beside: Language | null;
  readonly name: TextWords;
  readonly description: TextWords;
  /** The tag „do sprawdzenia” of the second language's name and description, or null. */
  readonly stale: Readonly<Record<MapTabText, { readonly text: string; readonly tip: string } | null>>;
  /** A shown language of the text holds characters a field hides. */
  readonly hidden: Readonly<Record<MapTabText, boolean>>;
  readonly author: string;
  /** The main map's music first, then each sub-map's. */
  readonly music: readonly MapMusic[];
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
const KINDS: readonly EditorDocument['kind'][] = ['skirmish', 'scenario'];

export interface MapTabEvents {
  /** The author chose the other kind, which asks before it changes anything. */
  kind(kind: EditorDocument['kind']): void;
  text(field: MapTabText, language: Language, value: string): void;
  author(value: string): void;
  music(subMap: SubMapId | null, piece: number | null): void;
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
 * rest follows the map. Author and music share one row under the picture; a skirmish says above them
 * that it needs nothing more. The music has a line for the main map and each sub-map; a line's piece
 * plays from its button, and stops once any line holds another piece.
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
  const musicFailed = element('p', 'editor-note');
  const previews = createPreviewButtons(sounds.player, sounds.words, musicFailed);
  /** One map's line: its name beside the select once the map has sub-maps, and the play button. */
  interface MusicLine {
    readonly row: HTMLElement;
    readonly name: HTMLElement;
    readonly select: DropdownHandle<MusicChoice>;
    readonly listen: PreviewButton;
    readonly silent: HTMLElement;
  }
  const musicLineOf = (subMap: SubMapId | null): MusicLine => {
    const select = dropdownControl<MusicChoice>({
      label: map.music,
      className: 'on-res-select',
      entries: musicEntriesFor(null),
      active: NO_MUSIC,
      onPick: (id) => events.music(subMap, id === NO_MUSIC ? null : Number(id)),
    });
    select.root.classList.add('on-res-field');
    const listen = previews.button();
    const name = element('span', 'editor-texts__musicname editor-maptext');
    const line = element('span', 'editor-texts__musicline');
    line.append(select.root, listen.element);
    // A number the game gives no piece says so where the author looks, beside its button's reason.
    const silent = note(map.musicNoSegment);
    const row = element('div', 'editor-texts__musicrow');
    row.append(name, line, silent);
    return { row, name, select, listen, silent };
  };
  /** Kept per map while the tab lives, so a sub-map an undo brings back gets its line again. */
  const musicLines = new Map<SubMapId | null, MusicLine>();
  const musicRows = element('div', 'editor-texts__musicrows');
  const musicField = element('div', 'editor-texts__single editor-texts__music');
  const musicCaption = element('span', 'editor-texts__caption');
  write(musicCaption, map.music);
  const musicNote = note(map.subMapMusicNote);
  musicField.append(musicCaption, musicRows, musicNote, musicFailed);
  /** The pieces the lines held when last shown; another set stops the piece that plays. */
  let listened = '';

  const more = element('div', 'editor-texts__more');
  more.append(authorField, musicField);
  const enough = note(map.enough);
  enough.classList.add('editor-texts__enough');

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
    heading(map.authorMusic),
    more,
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

  const showMusic = (music: readonly MapMusic[]): void => {
    const several = music.length > 1;
    const rows = music.map(({ subMap, name: mapName, piece }) => {
      const line = musicLines.get(subMap) ?? musicLineOf(subMap);
      musicLines.set(subMap, line);
      write(line.name, mapName);
      setTip(line.name, mapName);
      setHidden(line.name, !several);
      setAttribute(
        line.select.button,
        'aria-label',
        several ? formatMessage(map.musicOf, { map: mapName }) : map.music,
      );
      line.select.setEntries(musicEntriesFor(piece));
      line.select.setActive(piece === null ? NO_MUSIC : `${piece}`);
      setHidden(line.silent, piece === null || musicStem(piece) !== null);
      line.listen.show(
        piece === null
          ? { sound: null, name: map.musicNone, silent: map.musicNoPiece }
          : { sound: { kind: 'music', piece }, name: pieceName(piece), silent: map.musicNoSegment },
      );
      return line.row;
    });
    // A gone sub-map's button names no sound, so the note never speaks of it.
    for (const [subMap, line] of musicLines)
      if (!music.some((each) => each.subMap === subMap))
        line.listen.show({ sound: null, name: '', silent: '' });
    const same =
      rows.length === musicRows.children.length && rows.every((row, at) => musicRows.children[at] === row);
    if (!same) musicRows.replaceChildren(...rows);
    musicRows.dataset.several = String(several);
    setHidden(musicNote, !several);
    const heard = music.map(({ subMap, piece }) => `${subMap ?? ''}:${piece ?? ''}`).join(' ');
    if (heard !== listened) sounds.player.stop();
    listened = heard;
  };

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
      showMusic(view.music);
      setHidden(enough, view.kind !== 'skirmish');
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
export function mapTabView(
  model: MapModel,
  context: Omit<RowContext, 'unused'>,
  picture: string | null,
): MapTabView {
  const { words, names, required, beside, stale, localeTag } = context;
  const { map, table } = words;
  const meta = model.meta;
  const title = metaWords(meta, 'title');
  const description = metaWords(meta, 'description');
  const { width, height } = model.main.terrain;
  const players = model.main.script.seats.filter((seat) => seat.control !== 'none').length;
  const line = [
    map.kinds[model.editor.kind],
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
    kind: model.editor.kind,
    required,
    beside,
    name: title,
    description,
    stale: { title: staleTag('title', title), description: staleTag('description', description) },
    hidden: { title: holdsHidden(title), description: holdsHidden(description) },
    author: meta.author?.name ?? '',
    music: [
      { subMap: null, name: map.musicMain, piece: meta.listing.music ?? null },
      // A hostile meta document may list one sub-map twice; it is one line.
      ...meta.subMaps
        .filter((subMap, at) => meta.subMaps.findIndex((each) => each.id === subMap.id) === at)
        .map((subMap) => ({
          subMap: subMap.id,
          name: shownMapText(subMap.title[required] ?? Object.values(subMap.title)[0] ?? ''),
          piece: subMap.music ?? null,
        })),
    ],
    card: {
      picture,
      name: title[required] ?? Object.values(title)[0] ?? '',
      line,
      description: description[required] ?? null,
    },
  };
}
