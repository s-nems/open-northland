import {
  type AssetId,
  type Language,
  MAP_MUSIC_NAMES,
  MAP_TRAIT_VALUES,
  MAX_AUTHOR_CHARS,
  type MapTraitLabel,
  type MapTraits,
  type SubMapId,
} from '@open-northland/data';
import { type EditorDocument, MAP_KINDS, type MapModel } from '@open-northland/editor/model';
import {
  metaWords,
  OFFERED_DESCRIPTION_CHARS,
  OFFERED_NAME_CHARS,
  type TextWords,
} from '@open-northland/editor/texts';
import { countText, formatMessage, messages } from '@open-northland/i18n';
import {
  MAX_DESCRIPTION_CHARS,
  MAX_TITLE_CHARS,
  type MapMusicChoice,
  type MetaDocument,
} from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { type DropdownChoice, type DropdownHandle, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { noteLine } from '../../controls/note.js';
import { showStored } from '../../controls/stored-text.js';
import type { EditorMessages } from '../../i18n/index.js';
import type { MapChoice } from '../../reading/map-choices.js';
import { createPreviewButtons, type GameSoundPlayer, type PreviewButton } from '../../shell/game-sound.js';
import { hasHiddenCharacters, shownMapText } from '../../shell/map-text.js';
import { createFieldPair, textField } from './field-pair.js';
import type { FileSlotView } from './files/slot.js';
import { UPLOAD_ACCEPT } from './files/tab.js';
import type { FileWordsContext } from './files/words.js';
import { musicLabel } from './music.js';
import type { RowContext } from './row-words.js';
import type { TextKind } from './rows.js';

const DESCRIPTION_ROWS = 5;
/** The music select's choice of no music, and the prefix of a choice of one of the map's recordings. */
const NO_MUSIC = 'none';
/** A label's choice of no value, which no value of `MAP_TRAIT_VALUES` is. */
const NO_TRAIT = 'none';
const RECORDING_CHOICE = 'recording:';

/** A text of the tab that has translations. */
export type MapTabText = 'title' | 'description' | 'modeTitle' | 'modeDescription';

/** The tab's field a text of `kind` is written in: the map's name and description, a mode's name and
 *  line; any other text of the map is its description's neighbour. */
export function mapTabFieldOf(kind: TextKind): MapTabText {
  switch (kind) {
    case 'mapName':
      return 'title';
    case 'modeTitle':
    case 'modeDescription':
      return kind;
    default:
      return 'description';
  }
}

/** The mode choice of no map, and of an imported base map's own rules; a map id holds neither, as
 *  neither is a slug. */
const NO_MODE = 'none:';
const OWN_RULES = 'own:';

/** What the map is a mode of: nothing, its own rules (an imported base map that names its own rules
 *  among its modes), or another map. */
export type ModeOf =
  { readonly kind: 'none' } | { readonly kind: 'ownRules' } | { readonly kind: 'map'; readonly map: string };

type StaleTag = { readonly text: string; readonly tip: string } | null;

/** The mode as the tab shows it, with its name and line while it is one. */
export interface ModeView {
  readonly of: ModeOf;
  readonly name: TextWords;
  readonly line: TextWords;
  readonly stale: Readonly<Record<'name' | 'line', StaleTag>>;
  readonly hidden: Readonly<Record<'name' | 'line', boolean>>;
}

/** The music of the main map (null) or of sub-map `subMap`, named by its title: a piece, a recording
 *  of the map, or none; and the map's recordings it may play, with the state of an upload made for it. */
export interface MusicLineView {
  readonly subMap: SubMapId | null;
  readonly name: string;
  readonly piece: MapMusicChoice | null;
  readonly recordings: FileSlotView;
}

export interface MapTabView {
  readonly kind: EditorDocument['kind'];
  readonly required: Language;
  readonly beside: Language | null;
  readonly name: TextWords;
  readonly description: TextWords;
  /** The tag „do sprawdzenia” of the second language's name and description, or null. */
  readonly stale: Readonly<Record<'title' | 'description', StaleTag>>;
  /** A shown language of the text holds characters a field hides. */
  readonly hidden: Readonly<Record<'title' | 'description', boolean>>;
  readonly author: string;
  /** What the map lists label the map with. */
  readonly traits: MapTraits;
  /** The main map's music first, then each sub-map's. */
  readonly music: readonly MusicLineView[];
  readonly mode: ModeView;
  /** „Tak zobaczy ją gracz”: the map's picture, the name, the line under it, and the description or
   *  null; the picture is the URL of the menu picture, null without one. */
  readonly card: {
    readonly picture: string | null;
    readonly name: string;
    readonly line: string;
    readonly description: string | null;
  };
}

export interface MapTabEvents {
  /** The author chose the other kind, which asks before it changes anything. */
  kind(kind: EditorDocument['kind']): void;
  /** Writes a text; the words of why the stored one stays, or null once it was taken. */
  text(field: MapTabText, language: Language, value: string): string | null;
  author(value: string): void;
  /** The author labelled the map, or took the label away for null. */
  trait(label: MapTraitLabel, value: string | null): void;
  music(subMap: SubMapId | null, piece: MapMusicChoice | null): void;
  /** A recording uploaded to be the music of the main map (null) or a sub-map. */
  musicUpload(subMap: SubMapId | null, file: File): void;
  musicDismiss(subMap: SubMapId | null): void;
  /** The author picked the map this one is a mode of, or none for null. */
  modeOf(of: string | null): void;
}

export interface MapTab {
  readonly element: HTMLElement;
  show(view: MapTabView): void;
  /** Put the keyboard on a text's field in `language`. */
  focus(field: MapTabText, language: Language): void;
  /** Put the keyboard on the map this one is a mode of. */
  focusMode(): void;
  dispose(): void;
}

/** The game's sounds as the tab plays its music piece: the player and the words of its button. */
export interface MapTabSounds {
  readonly player: GameSoundPlayer;
  readonly words: EditorMessages['shell']['preview'];
}

/** The tab „Mapa”. A field commits when it is left; one that holds the keyboard keeps what the author
 *  typed while the rest follows the map. A music line's piece stops once another line plays one. */
export function createMapTab(
  words: EditorMessages['texts'],
  kinds: EditorMessages['first']['newMap']['kinds'],
  names: Readonly<Record<Language, string>>,
  events: MapTabEvents,
  pictureSlot: HTMLElement,
  sounds: MapTabSounds,
  files: () => FileWordsContext,
  maps: readonly MapChoice[],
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
    const node = noteLine(text);
    return node;
  };

  const kindChoice = element('div', 'on-segmented editor-texts__kind');
  kindChoice.setAttribute('role', 'group');
  kindChoice.setAttribute('aria-label', map.kind);
  const kindButtons = MAP_KINDS.map((each) => {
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
      commit: (language, value) => events.text(which, language, value),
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

  const modeWords = map.mode;
  const modeMaps: DropdownChoice<string>[] = maps.map((each) => ({
    id: each.id,
    label: each.title,
    detail: each.id,
  }));
  const noMode: DropdownChoice<string> = { id: NO_MODE, label: modeWords.none };
  const ownRules: DropdownChoice<string> = { id: OWN_RULES, label: modeWords.ownRules };
  const modeSelect = dropdownControl<string>({
    label: modeWords.of,
    className: 'on-res-select',
    entries: [noMode, ...modeMaps],
    active: NO_MODE,
    onPick: (id) => {
      if (id !== OWN_RULES) events.modeOf(id === NO_MODE ? null : id);
    },
  });
  modeSelect.root.classList.add('on-res-field');
  const modeField = element('label', 'editor-texts__single');
  const modeCaption = element('span', 'editor-texts__caption');
  write(modeCaption, modeWords.of);
  modeField.append(modeCaption, modeSelect.root);
  const modeName = pair('modeTitle', modeWords.name, words.kinds.modeTitle, null, MAX_TITLE_CHARS);
  const modeLine = pair(
    'modeDescription',
    modeWords.line,
    words.kinds.modeDescription,
    null,
    MAX_DESCRIPTION_CHARS,
  );
  const modeTexts = element('div', 'editor-texts__mode');
  modeTexts.append(modeName.root, modeLine.root);
  const modeSection = element('div', 'editor-texts__modesection');
  modeSection.append(
    note(modeWords.note),
    ...(maps.length === 0 ? [note(modeWords.noMaps)] : []),
    modeField,
    modeTexts,
  );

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

  // The lists' own words, so the author reads a label as the players will.
  const traitWords = messages().mainMenu.mapSelect;
  const traitRow = element('div', 'editor-texts__traits');
  const traitSelects = (Object.keys(MAP_TRAIT_VALUES) as MapTraitLabel[]).map((label) => {
    const valueWords: Readonly<Record<string, string>> = traitWords.traits[label];
    const select = dropdownControl<string>({
      label: traitWords.traitCaptions[label],
      className: 'on-res-select',
      entries: [
        { id: NO_TRAIT, label: map.traitNone },
        ...MAP_TRAIT_VALUES[label].map((value) => ({ id: value, label: valueWords[value] ?? value })),
      ],
      active: NO_TRAIT,
      onPick: (id) => events.trait(label, id === NO_TRAIT ? null : id),
    });
    select.root.classList.add('on-res-field');
    const field = element('label', 'editor-texts__single');
    const caption = element('span', 'editor-texts__caption');
    write(caption, traitWords.traitCaptions[label]);
    field.append(caption, select.root);
    traitRow.append(field);
    return { label, select };
  });

  type MusicChoice = string;
  const pieceEntries: DropdownChoice<MusicChoice>[] = MAP_MUSIC_NAMES.map((piece) => ({
    id: piece,
    // The piece's name in words beside the name the map stores.
    label: musicLabel(piece, map.musicPieces),
    detail: piece,
  }));
  const musicFailed = element('p', 'editor-note');
  const previews = createPreviewButtons(sounds.player, sounds.words, musicFailed);
  /** One map's line: its name beside the select once the map has sub-maps, the button that plays what
   *  the select holds, „Dodaj nagranie”, and under them an upload's state and the note on recordings. */
  interface MusicLine {
    readonly row: HTMLElement;
    readonly name: HTMLElement;
    readonly select: DropdownHandle<MusicChoice>;
    readonly listen: PreviewButton;
    readonly converting: HTMLElement;
    readonly refusal: HTMLElement;
    readonly refusalList: HTMLElement;
    readonly dismiss: HTMLButtonElement;
    readonly recordingNote: HTMLElement;
  }
  const musicLineOf = (subMap: SubMapId | null): MusicLine => {
    const select = dropdownControl<MusicChoice>({
      label: map.music,
      className: 'on-res-select',
      entries: [{ id: NO_MUSIC, label: map.musicNone }],
      active: NO_MUSIC,
      onPick: (id) => events.music(subMap, musicOfChoice(id)),
    });
    select.root.classList.add('on-res-field');
    const listen = previews.button();
    const input = element('input', '');
    input.type = 'file';
    input.accept = UPLOAD_ACCEPT.recording;
    input.hidden = true;
    input.addEventListener('change', () => {
      const [file] = input.files ?? [];
      input.value = '';
      if (file !== undefined) events.musicUpload(subMap, file);
    });
    const add = button('on-button', GLYPH.plus);
    const addLabel = element('span', '');
    write(addLabel, map.musicAdd);
    add.append(addLabel);
    add.addEventListener('click', () => input.click());
    const name = element('span', 'editor-texts__musicname editor-maptext');
    const line = element('span', 'editor-texts__musicline');
    line.append(select.root, listen.element, add, input);
    const converting = element('p', 'editor-note');
    const refusal = element('div', 'editor-files__error');
    refusal.setAttribute('role', 'alert');
    const refusalList = element('ul', 'editor-files__errorlist');
    const dismiss = button('on-button');
    dismiss.addEventListener('click', () => {
      events.musicDismiss(subMap);
      add.focus();
    });
    refusal.append(element('span', 'editor-files__errorglyph', GLYPH.warning), refusalList, dismiss);
    const recordingNote = noteLine(map.musicOwnNote);
    const row = element('div', 'editor-texts__musicrow');
    row.append(name, line, converting, refusal, recordingNote);
    return { row, name, select, listen, converting, refusal, refusalList, dismiss, recordingNote };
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
    traitRow,
    heading(modeWords.heading),
    modeSection,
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

  const showMusic = (music: readonly MusicLineView[]): void => {
    const several = music.length > 1;
    const fileWords = files().words;
    const slotWords = fileWords.slot;
    const rows = music.map(({ subMap, name: mapName, piece, recordings }) => {
      const line = musicLines.get(subMap) ?? musicLineOf(subMap);
      musicLines.set(subMap, line);
      const recording = piece !== null && typeof piece === 'object' ? piece.recording : null;
      line.select.setEntries([
        { id: NO_MUSIC, label: map.musicNone },
        ...(recordings.choices.length === 0
          ? []
          : [
              {
                group: map.musicRecordings,
                choices: recordings.choices.map((choice) => ({
                  id: `${RECORDING_CHOICE}${choice.id}`,
                  label: formatMessage(slotWords.entry, { name: choice.name, size: choice.size }),
                })),
              },
            ]),
        { group: map.musicGamePieces, choices: pieceEntries },
      ]);
      line.select.setActive(
        recording !== null ? `${RECORDING_CHOICE}${recording}` : typeof piece === 'string' ? piece : NO_MUSIC,
      );
      write(line.name, mapName);
      setTip(line.name, mapName);
      setHidden(line.name, !several);
      setAttribute(
        line.select.button,
        'aria-label',
        several ? formatMessage(map.musicOf, { map: mapName }) : map.music,
      );
      const chosenName =
        recording === null
          ? null
          : (recordings.choices.find((choice) => choice.id === recording)?.name ?? map.musicRecordings);
      line.listen.show(
        recording !== null
          ? {
              sound: { kind: 'recording', asset: recording },
              name: chosenName ?? '',
              silent: fileWords.noBytes,
            }
          : typeof piece === 'string'
            ? { sound: { kind: 'music', piece }, name: musicLabel(piece, map.musicPieces), silent: '' }
            : { sound: null, name: map.musicNone, silent: map.musicNoPiece },
      );
      write(line.converting, slotWords.converting);
      setHidden(line.converting, !recordings.converting);
      setHidden(line.refusal, recordings.refusals.length === 0);
      line.refusalList.replaceChildren(
        ...recordings.refusals.map((text) => {
          const item = element('li', '');
          write(item, text);
          return item;
        }),
      );
      write(line.dismiss, fileWords.dismiss);
      setHidden(line.recordingNote, recording === null);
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
    const heard = music
      .map(({ subMap, piece }) => `${subMap ?? ''}:${typeof piece === 'object' ? piece?.recording : piece}`)
      .join(' ');
    if (heard !== listened) sounds.player.stop();
    listened = heard;
  };

  const showMode = (mode: ModeView, required: Language, beside: Language | null): void => {
    const { of } = mode;
    // A map the game no longer lists stays a choice under its id, so the author sees what it names.
    const unlisted = of.kind === 'map' && !maps.some((each) => each.id === of.map);
    modeSelect.setEntries([
      ...(of.kind === 'ownRules' ? [ownRules] : []),
      noMode,
      ...(unlisted ? [{ id: of.map, label: of.map }] : []),
      ...modeMaps,
    ]);
    modeSelect.setActive(of.kind === 'map' ? of.map : of.kind === 'ownRules' ? OWN_RULES : NO_MODE);
    modeSelect.setDisabled(maps.length === 0 && of.kind === 'none');
    setHidden(modeTexts, of.kind === 'none');
    if (of.kind === 'none') return;
    modeName.show({ required, beside, words: mode.name, stale: mode.stale.name, hidden: mode.hidden.name });
    modeLine.show({ required, beside, words: mode.line, stale: mode.stale.line, hidden: mode.hidden.line });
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
      showMode(view.mode, required, beside);
      showStored(author, view.author);
      for (const { label, select } of traitSelects) select.setActive(view.traits[label] ?? NO_TRAIT);
      showMusic(view.music);
      setHidden(enough, view.kind !== 'skirmish');
      write(cardLine, shownMapText(view.card.line));
      const { picture } = view.card;
      setHidden(cardPicture, picture === null);
      if (picture !== null && cardPicture.getAttribute('src') !== picture) cardPicture.src = picture;
      showCard(view.card.name, view.card.description);
    },
    focus(field, target) {
      ({ title: name, description, modeTitle: modeName, modeDescription: modeLine })[field].focus(target);
    },
    focusMode: () => modeSelect.button.focus(),
    dispose: () => previews.dispose(),
  };
}

/** The music a choice of the select stands for. */
function musicOfChoice(id: string): MapMusicChoice | null {
  if (id === NO_MUSIC) return null;
  if (id.startsWith(RECORDING_CHOICE)) return { recording: id.slice(RECORDING_CHOICE.length) };
  const piece = MAP_MUSIC_NAMES.find((name) => name === id);
  return piece ?? null;
}

/** The recording a music choice plays, else null. */
function recordingOf(music: MapMusicChoice | undefined): AssetId | null {
  return music !== undefined && typeof music === 'object' ? music.recording : null;
}

/** The tab's view of the map as it stands: its texts, the session's second language with the marks
 *  „do sprawdzenia” of its translations, and the card with the menu picture at `picture`. */
export function mapTabView(
  model: MapModel,
  context: Omit<RowContext, 'unused'>,
  picture: string | null,
  /** The recordings the music of the main map (null) or a sub-map may play, `chosen` among them. */
  musicRecordings: (subMap: SubMapId | null, chosen: AssetId | null) => FileSlotView,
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
    countText(map.players, players, localeTag),
    ...(meta.author === undefined ? [] : [formatMessage(map.by, { name: meta.author.name })]),
  ].join(map.metaJoiner);
  const holdsHidden = (text: TextWords): boolean =>
    [required, beside].some(
      (each) => each !== null && hasHiddenCharacters(text[each] ?? '', { lineBreaks: text === description }),
    );
  const staleTag = (key: MapTabText, text: TextWords): StaleTag =>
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
    traits: meta.listing.traits ?? {},
    mode: modeView(meta.listing.mode, holdsHidden, staleTag),
    music: [
      {
        subMap: null,
        name: map.musicMain,
        piece: meta.listing.music ?? null,
        recordings: musicRecordings(null, recordingOf(meta.listing.music)),
      },
      // A hostile meta document may list one sub-map twice; it is one line.
      ...meta.subMaps
        .filter((subMap, at) => meta.subMaps.findIndex((each) => each.id === subMap.id) === at)
        .map((subMap) => ({
          subMap: subMap.id,
          name: shownMapText(subMap.title[required] ?? Object.values(subMap.title)[0] ?? ''),
          piece: subMap.music ?? null,
          recordings: musicRecordings(subMap.id, recordingOf(subMap.music)),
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

function modeView(
  mode: MetaDocument['listing']['mode'],
  holdsHidden: (text: TextWords) => boolean,
  staleTag: (key: MapTabText, text: TextWords) => StaleTag,
): ModeView {
  const name = mode?.title ?? {};
  const line = mode?.description ?? {};
  const of: ModeOf =
    mode === undefined
      ? { kind: 'none' }
      : mode.of === undefined
        ? { kind: 'ownRules' }
        : { kind: 'map', map: mode.of };
  return {
    of,
    name,
    line,
    stale: { name: staleTag('modeTitle', name), line: staleTag('modeDescription', line) },
    hidden: { name: holdsHidden(name), line: holdsHidden(line) },
  };
}
