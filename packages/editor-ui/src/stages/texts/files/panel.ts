import { MAX_MAP_TRANSFER_BYTES } from '@open-northland/content/transfer/index';
import type { AssetId, Language, SubMapId } from '@open-northland/data';
import {
  type AssetUse,
  assetBudget,
  assetUses,
  placeKind,
  removeAsset,
  removeUnusedAssets,
  renameAsset,
  setMapPicture,
} from '@open-northland/editor/assets';
import { commitDocumentEdit, type DocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { storedFilm } from '@open-northland/formats/video/film';
import { countText } from '@open-northland/i18n';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetKindOf,
  type BriefingDocument,
  idNumber,
  isPictureAsset,
  MAX_FILM_HEIGHT,
  MAX_FILM_WIDTH,
  MAX_PICTURE_SIDE,
  type MetaDocument,
  type PageId,
  type QuestionId,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { EditorDialog } from '../../../controls/dialog.js';
import type { FilmPreview } from '../../../controls/film-preview.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import type { FilmJobs } from '../../../uploads/film/jobs.js';
import { placeText } from '../row-words.js';
import { openFileDialog, openPicturePreview } from './dialogs.js';
import { subtitleLanguages } from './film-uploads.js';
import { filmProgressText } from './film-words.js';
import { createFileMedia, type FileMedia } from './media.js';
import type { RoomSize } from './room-size.js';
import {
  createFileSession,
  type PageFileUse,
  type PageSlotPlace,
  type QuestionSlotPlace,
  type SlotPlace,
  samePlace,
} from './session.js';
import { createFileSlot, type FileSlotView, type SlotFilms } from './slot.js';
import { createFilesTab, type FileRow, type FilesTabView } from './tab.js';
import {
  type FileWordsContext,
  fallbackFileName,
  fileName,
  fileSize,
  refusalText,
  sourceText,
  useText,
} from './words.js';

/** A tab of the Texts stage that the files lead to. */
export type FilesLeadTo = 'map' | 'pages' | 'files';

export interface FilesPanelDeps {
  readonly words: EditorMessages['texts'];
  readonly shell: EditorMessages['shell'];
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  readonly model: MapModel;
  readonly history: History;
  readonly uploads: UploadConverter;
  /** The films the session converts. */
  readonly films: FilmJobs;
  /** Plays a film of the map in a window. */
  readonly filmPreview: FilmPreview;
  /** What a room sends a joining player, the session's. */
  readonly room: RoomSize;
  /** The languages of the map, the required one first, which a film's subtitles are offered in. */
  readonly languages: () => readonly Language[];
  readonly scale: () => number;
  readonly toast: (text: string) => void;
  /** Opens a tab of the stage: a use's place, or „Pliki” on a refusal. */
  readonly open: (tab: FilesLeadTo) => void;
  /** Whether „Pliki” is the open tab, the only time it is drawn. */
  readonly shown: () => boolean;
  /** The uploads, the refusals or the recording that plays changed: the page's slots follow. */
  readonly slotsChanged: () => void;
  /** An upload into a page's slot was refused: the keyboard goes to the refusal while it shows. */
  readonly pageRefused: (place: PageSlotPlace) => void;
  /** An upload into a map's music was refused: the tab „Mapa” shows the refusal. */
  readonly musicRefused: () => void;
  /** Opens the page a file is used on, the keyboard on the block that holds it. */
  readonly openPage: (use: PageFileUse) => void;
  /** Opens a rule that plays a recording. */
  readonly openRule: (subMap: SubMapId | null, rule: RuleId) => void;
  /** Opens a question that shows a picture. */
  readonly openQuestion: (subMap: SubMapId | null, question: QuestionId) => void;
  /** How a page of scope `subMap` is named where the author reads it. */
  readonly pageName: (subMap: SubMapId | null, page: PageId) => string;
}

/** What a slot of another stage hears of the files: the uploads or the refusals changed, or an upload
 *  into a question's picture was refused. */
export interface SlotListener {
  changed(): void;
  refused(place: QuestionSlotPlace): void;
}

/** The map's files as a page of „Odprawy” takes them: its slots, and the pictures and recordings its
 *  preview shows and plays; and as a question's picture slot in Reguły takes them. */
export interface PageFiles {
  readonly context: () => FileWordsContext;
  readonly media: FileMedia;
  /** Plays film `id` in a window; false when the session lacks its bytes. */
  watch(id: AssetId): boolean;
  /** The films that convert into a page's film block or wait for its poster. */
  readonly films: SlotFilms;
  /** How the slot that holds `chosen` and uploads into `place` stands. */
  view(chosen: AssetId | null, place: SlotPlace): FileSlotView;
  upload(file: File, place: SlotPlace): void;
  /** Dismisses the refusals slot `place` shows. */
  dismiss(place: SlotPlace): void;
  /** How the step that puts file `id`, or none, in `place` names it. */
  pickName(place: SlotPlace, id: AssetId | null): string;
  /** How the map's file `id` is named where the author reads it; null for a file the map lacks. */
  name(id: AssetId): string | null;
  /** Hears the uploads and refusals of every slot until the call it gives back. */
  listen(listener: SlotListener): () => void;
}

/** The map's files in the Texts stage: the tab „Pliki” and the menu picture's slot on „Mapa”. */
export interface FilesPanel {
  readonly tab: HTMLElement;
  readonly slot: HTMLElement;
  /** Draws „Pliki” as the map and the session stand, when it is the open tab. */
  show(): void;
  /** Draws the menu picture's slot and answers the picture's URL, null without one. */
  showSlot(): string | null;
  /** The dialog the files opened, which takes the keys. */
  readonly dialog: EditorDialog | null;
  readonly pages: PageFiles;
  /** An undo or redo changed the map: the slots' refusals go. */
  travelled(): void;
  /** Show „Pliki” with the keyboard on the row of file `id`. */
  reveal(id: AssetId): void;
  /** After an undo or redo of a step of the list of files: the keyboard goes to the row of a file
   *  that came, else to the row in the place of one that went. `before` is the list the step began
   *  with. */
  revealChange(before: readonly Asset[]): void;
  /** The tab or the stage that played a recording went out of view: it stops. */
  silence(): void;
  dispose(): void;
}

/** The menu picture's place. */
const MAP_PICTURE: SlotPlace = { kind: 'mapPicture' };

/** The map's files of the Texts stage: every edit one undo step, a removal that asks while some place
 *  uses the file, and the keyboard on the next sensible control after each. */
export function createFilesPanel(deps: FilesPanelDeps): FilesPanel {
  const { model, history, words } = deps;
  const own = words.files;
  const context = (): FileWordsContext => ({
    words: own,
    listJoiner: deps.shell.listJoiner,
    names: deps.names,
    localeTag: deps.localeTag,
    pageName: deps.pageName,
    placeName(use) {
      const placeWords = { texts: words, shell: deps.shell };
      if (use.kind === 'rule')
        return placeText(
          { kind: 'rule', rule: use.rule, number: use.number, label: use.label },
          use.subMap,
          model,
          placeWords,
        );
      if (use.kind === 'question')
        return placeText(
          { kind: 'question', number: idNumber(use.question), label: use.label },
          use.subMap,
          model,
          placeWords,
        );
      return use.subMap === null
        ? words.files.uses.mapMusic
        : placeText({ kind: 'subMap', subMap: use.subMap }, null, model, placeWords);
    },
    filmName(film) {
      const asset = model.meta.assets.find((each) => each.id === film);
      return asset === undefined ? film : nameOf(asset);
    },
  });
  let dialog: EditorDialog | null = null;
  const closed = (): void => {
    dialog = null;
  };
  const commit = (edit: DocumentEdit): void => commitDocumentEdit(model, history, edit);
  const slotListeners = new Set<SlotListener>();
  /** The uploads or the refusals changed: every slot follows. */
  const slotsChanged = (): void => {
    deps.slotsChanged();
    for (const listener of slotListeners) listener.changed();
  };

  // A measure lands at any time, a preview open or not: only the bar follows it.
  const roomSize = deps.room;
  const stopRoom = roomSize.listen(showRoom);
  const media = createFileMedia(model.assetFiles, () => {
    show();
    slotsChanged();
  });
  const watch = (id: AssetId): boolean => {
    const film = model.meta.assets.find((asset) => asset.id === id);
    return film !== undefined && deps.filmPreview.play(id, nameOf(film));
  };
  /** The seconds each held film lasts, read from its bytes once. */
  const lengths = new Map<AssetId, number | null>();
  const lengthOf = (id: AssetId): number | null => {
    if (lengths.has(id)) return lengths.get(id) ?? null;
    const file = model.assetFiles.get(id);
    if (file === undefined) return null;
    const read = storedFilm(file.bytes);
    const seconds = read.kind === 'refused' ? null : read.seconds;
    lengths.set(id, seconds);
    return seconds;
  };
  const session = createFileSession({
    model,
    history,
    converter: deps.uploads,
    films: deps.films,
    lengths,
    words: context,
    shell: deps.shell,
    nameOf,
    toast: deps.toast,
    changed: () => {
      show();
      showSlot();
      slotsChanged();
    },
    progressed: () => {
      show();
      slotsChanged();
    },
    refused(anchor) {
      if (anchor.kind !== 'slot') {
        deps.open('files');
        tab.focusRefusal(anchor.kind === 'row' ? anchor.asset : null);
      } else if (anchor.place.kind === 'mapPicture') {
        showSlot();
        slot.focusRefusal();
      } else if (anchor.place.kind === 'music') deps.musicRefused();
      else if (anchor.place.kind === 'question') {
        const { place } = anchor;
        for (const listener of slotListeners) listener.refused(place);
      } else deps.pageRefused(anchor.place);
    },
    left(id) {
      if (media.current === id) media.stop();
    },
    landed(id, how) {
      if (!deps.shown()) return;
      show();
      if (how === 'replaced') tab.focusReplace(id);
      else tab.focusRow(id);
    },
  });
  const slotFilms: SlotFilms = {
    cancel: (key) => session.films.cancel(key),
    poster: (key, file) => session.films.poster(key, file),
    drop: (key) => session.films.drop(key),
  };
  const tab = createFilesTab(context, {
    add: (files) => session.upload(files, { kind: 'list' }),
    watch: (row) => watch(row.asset.id),
    cancelFilm: (key) => session.films.cancel(key),
    poster: (key, file) => session.films.poster(key, file),
    dropPoster: (key) => session.films.drop(key),
    subtitles: (row, language, file) => session.films.subtitles(row.asset.id, language, file),
    dismiss() {
      session.dismiss(null);
      tab.focusAdd();
    },
    preview(row) {
      const url = media.url(row.asset.id);
      if (url === null || !isPictureAsset(row.asset)) return;
      const size = fileSize(row.asset.bytes, context());
      dialog = openPicturePreview({
        words: own,
        name: row.name,
        url,
        line: `${row.asset.width} × ${row.asset.height} px · ${size}`,
        scale: deps.scale(),
        closed,
      });
    },
    play: (id) => media.play(id),
    stop: () => media.stop(),
    rename(row, label) {
      commit(renameAsset(model, row.asset.id, label, row.fallback));
      show();
    },
    replace: (row, file) => session.replace(row.asset.id, file),
    remove,
    removeUnused() {
      const edit = removeUnusedAssets(model);
      commit(edit);
      show();
      const { count } = edit.step.params;
      if (typeof count === 'number' && count > 0) {
        deps.toast(countText(own.toasts.removedUnused, count, deps.localeTag));
      }
      tab.focusRowAt(0);
    },
    thumb: (id) => media.url(id),
    open(row: FileRow, use: AssetUse) {
      if (use.kind === 'mapPicture') {
        deps.open('map');
        slot.land();
      } else if (
        use.kind === 'itemIcon' ||
        use.kind === 'itemGround' ||
        use.kind === 'peopleIcon' ||
        use.kind === 'peopleGraphic' ||
        use.kind === 'buildingGraphic'
      ) {
        // The peoples button opens the peoples dialog; this stage has no row for it to focus.
      } else if (use.kind === 'music') deps.open('map');
      else if (use.kind === 'rule') deps.openRule(use.subMap, use.rule);
      else if (use.kind === 'question') deps.openQuestion(use.subMap, use.question);
      else if (use.kind === 'film') tab.focusRow(use.film);
      else deps.openPage({ subMap: use.subMap, page: use.page, asset: row.asset.id, language: use.language });
    },
  });
  const slot = createFileSlot(context, { kind: 'picture' }, words.map.picture, {
    pick(id) {
      commit(setMapPicture(model, id, pickName(MAP_PICTURE, id)));
      session.dismiss(MAP_PICTURE);
    },
    upload: (file) => session.upload([file], MAP_PICTURE),
    dismiss() {
      session.dismiss(MAP_PICTURE);
      slot.focus();
    },
  });

  /** What names the map's files beside the session, read again once a document that names files is
   *  another: each file's uses, and its number among the map's files. */
  let read: {
    readonly meta: MetaDocument;
    readonly briefings: readonly (BriefingDocument | ScriptDocument)[];
    readonly uses: ReturnType<typeof assetUses>;
    readonly numbers: ReadonlyMap<AssetId, number>;
  } | null = null;
  function namers(): NonNullable<typeof read> {
    // A script names recordings too, so each scope's briefing and script are read again once another.
    const briefings = [model.main, ...model.subMaps.values()].flatMap((scope) => [
      scope.briefing,
      scope.script,
    ]);
    const same =
      read?.meta === model.meta &&
      read.briefings.length === briefings.length &&
      read.briefings.every((briefing, at) => briefing === briefings[at]);
    if (read === null || !same) {
      const numbers = new Map(model.meta.assets.map((asset, at) => [asset.id, at + 1]));
      read = { meta: model.meta, briefings, uses: assetUses(model), numbers };
    }
    return read;
  }

  function namingOf(asset: Asset) {
    const { uses, numbers } = namers();
    return {
      uploaded: session.source(asset.id)?.name,
      use: uses.get(asset.id)?.[0],
      number: numbers.get(asset.id) ?? 0,
    };
  }

  function nameOf(asset: Asset): string {
    return fileName(asset, namingOf(asset), context());
  }

  function fallbackOf(asset: Asset): string {
    return fallbackFileName(asset, namingOf(asset), context());
  }

  /** The name `asset` was uploaded under, where its row is named otherwise. */
  function uploadedBeside(asset: Asset): string | null {
    const uploaded = session.source(asset.id)?.name;
    return uploaded === undefined || uploaded === nameOf(asset) ? null : uploaded;
  }

  /** Whether `asset` only serves a film, as its poster or subtitles, so the film's row stands for it. */
  const servesFilm = (asset: Asset, uses: readonly AssetUse[]): boolean =>
    assetKindOf(asset.type) !== 'film' && uses.length > 0 && uses.every((use) => use.kind === 'film');

  function filmParts(asset: Asset): FileRow['film'] {
    if (asset.type !== 'video/webm') return null;
    const { names } = context();
    return {
      poster: asset.poster,
      seconds: lengthOf(asset.id),
      subtitles: subtitleLanguages(asset, deps.languages()).map((language) => {
        const id = asset.subtitles?.[language] ?? null;
        const held = id === null ? undefined : model.meta.assets.find((each) => each.id === id);
        return {
          language,
          name: names[language],
          file: held === undefined ? null : (held.label ?? session.source(held.id)?.name ?? names[language]),
          held: held !== undefined && model.assetFiles.get(held.id) !== undefined,
        };
      }),
    };
  }

  function show(): void {
    if (!deps.shown()) return;
    const { uses } = namers();
    const replacing = new Set(session.pending.flatMap((upload) => upload.replacing ?? []));
    const converting = session.films.converting;
    const progressOf = (id: AssetId) => {
      const job = converting.find((each) => each.purpose.kind === 'replace' && each.purpose.film === id);
      return job === undefined
        ? null
        : {
            key: job.key,
            text: filmProgressText(job, context()),
            share: job.progress?.share ?? 0,
          };
    };
    const listed = session.refusals.filter((note) => note.anchor.kind === 'list').map((note) => note.text);
    const filmBudget = assetBudget(model.meta, 'films');
    const hasFilms = model.meta.assets.some((asset) => asset.type === 'video/webm') || converting.length > 0;
    tab.show({
      kind: model.editor.kind,
      budget: assetBudget(model.meta),
      films: hasFilms ? { bytes: filmBudget.bytes, maxBytes: filmBudget.maxBytes } : null,
      room: roomView(),
      rows: model.meta.assets.flatMap((asset) => {
        const used = uses.get(asset.id) ?? [];
        if (servesFilm(asset, used)) return [];
        return [
          {
            asset,
            name: nameOf(asset),
            fallback: fallbackOf(asset),
            label: asset.label ?? '',
            uploaded: uploadedBeside(asset),
            source: sourceText(session.source(asset.id), asset, context()),
            uses: used,
            // A film's row stands for its poster too, which replacing the film makes again.
            held:
              model.assetFiles.get(asset.id) !== undefined &&
              (asset.type !== 'video/webm' || model.assetFiles.get(asset.poster) !== undefined),
            replacing: replacing.has(asset.id),
            progress: progressOf(asset.id),
            film: filmParts(asset),
            refusal:
              session.refusals.find((note) => note.anchor.kind === 'row' && note.anchor.asset === asset.id)
                ?.text ?? null,
          },
        ];
      }),
      pending: session.pending,
      converting: session.pending.length + converting.length,
      filmJobs: converting.flatMap((job) =>
        job.purpose.kind === 'add' && job.purpose.place.kind === 'list'
          ? [
              {
                key: job.key,
                name: job.name,
                text: filmProgressText(job, context()),
                share: job.progress?.share ?? 0,
              },
            ]
          : [],
      ),
      posterWaits: session.films.waiting,
      refusals: listed,
      playing: media.playing,
      caps: {
        picture: ASSET_MAX_BYTES['image/png'],
        side: MAX_PICTURE_SIDE,
        film: ASSET_MAX_BYTES['video/webm'],
        filmSides: { width: MAX_FILM_WIDTH, height: MAX_FILM_HEIGHT },
      },
    });
  }

  function roomView(): FilesTabView['room'] {
    const size = roomSize.current();
    const behind = roomSize.leftBehind() ?? [];
    const travel = model.meta.assets.filter(
      (asset) =>
        asset.type === 'video/webm' &&
        model.assetFiles.get(asset.id) !== undefined &&
        !behind.includes(asset.id),
    );
    const films = travel.reduce((sum, film) => sum + film.bytes, 0);
    return {
      size: size.kind === 'measured' ? { kind: 'measured', bytes: size.bytes + films } : size,
      maxBytes: MAX_MAP_TRANSFER_BYTES,
      missing: missingName(),
      behind: behind.flatMap((id) => {
        const film = model.meta.assets.find((asset) => asset.id === id);
        return film === undefined ? [] : [nameOf(film)];
      }),
    };
  }

  function showRoom(): void {
    if (deps.shown()) tab.showRoom(roomView());
  }

  /** The name of the first listed file the editor lacks the bytes of. */
  function missingName(): string | null {
    const id = roomSize.missing();
    const asset = id === null ? undefined : model.meta.assets.find((each) => each.id === id);
    return asset === undefined ? null : nameOf(asset);
  }

  function showSlot(): string | null {
    const view = slotView(model.meta.picture ?? null, MAP_PICTURE);
    slot.show(view);
    return view.url;
  }

  function slotView(chosen: AssetId | null, place: SlotPlace): FileSlotView {
    const kind = placeKind(place);
    const choices = model.meta.assets.filter((asset) => assetKindOf(asset.type) === kind);
    // A file the map does not list as the slot's kind has nothing to show or play.
    const fits = choices.find((asset) => asset.id === chosen);
    // A film's slot shows the film's poster.
    const shown = fits?.type === 'video/webm' ? fits.poster : (fits?.id ?? null);
    const job = session.films.converting.find(
      (each) => each.purpose.kind === 'add' && samePlace(each.purpose.place, place),
    );
    const wait = session.films.waiting.find(
      (each) => each.purpose.kind === 'add' && samePlace(each.purpose.place, place),
    );
    return {
      choices: choices.map((asset) => ({
        id: asset.id,
        name: nameOf(asset),
        size: fileSize(asset.bytes, context()),
      })),
      chosen,
      url:
        shown === null || (fits?.type === 'video/webm' && model.assetFiles.get(fits.id) === undefined)
          ? null
          : media.url(shown),
      converting:
        job !== undefined ||
        wait?.converting === true ||
        session.pending.some((upload) => samePlace(upload.place, place)),
      progress: job === undefined ? null : { key: job.key, text: filmProgressText(job, context()) },
      poster: wait === undefined || wait.converting ? null : wait.key,
      refusals: session.refusals.flatMap((note) =>
        note.anchor.kind === 'slot' && samePlace(note.anchor.place, place) ? [note.text] : [],
      ),
      playing: chosen !== null && media.playing === chosen,
    };
  }

  function pickName(place: SlotPlace, id: AssetId | null): string {
    const picked = model.meta.assets.find((asset) => asset.id === id);
    if (picked !== undefined) return nameOf(picked);
    const kind = placeKind(place);
    return kind === 'recording' ? own.slot.noRecording : kind === 'film' ? own.slot.noFilm : own.slot.none;
  }

  /** The film whose row stands for file `id`, its poster or subtitles; null for any other file. */
  function filmOf(id: AssetId): AssetId | null {
    const film = model.meta.assets.find(
      (asset) =>
        asset.type === 'video/webm' &&
        asset.id !== id &&
        (asset.poster === id || Object.values(asset.subtitles ?? {}).includes(id)),
    );
    return film?.id ?? null;
  }

  function remove(row: FileRow): void {
    const index = model.meta.assets.findIndex((asset) => asset.id === row.asset.id);
    const removed = removeAsset(model, row.asset.id, row.name);
    if ('refused' in removed) {
      deps.toast(refusalText(row.name, removed.refused, context(), null));
      return;
    }
    const run = (): void => {
      if (media.current === row.asset.id) media.stop();
      commit(removed.edit);
      show();
      tab.focusRowAt(index);
    };
    if (row.uses.length === 0) {
      run();
      return;
    }
    dialog = openFileDialog({
      words: own.removeDialog,
      name: row.name,
      uses: row.uses.map((use) => useText(use, context())).join(deps.shell.listJoiner),
      scale: deps.scale(),
      confirm: run,
      closed,
    });
  }

  return {
    tab: tab.element,
    slot: slot.element,
    show,
    showSlot,
    get dialog() {
      return dialog;
    },
    travelled: () => session.dismissSlots(),
    reveal(id) {
      show();
      tab.focusRow(id);
    },
    revealChange(before) {
      show();
      const held = new Set(before.map((asset) => asset.id));
      const came = model.meta.assets.find((asset) => !held.has(asset.id));
      if (came !== undefined) {
        tab.focusRow(filmOf(came.id) ?? came.id);
        return;
      }
      // A film whose subtitles changed is another object: its row shows them.
      const film = model.meta.assets.find((asset) => {
        const was = before.find((each) => each.id === asset.id);
        return asset.type === 'video/webm' && was !== undefined && was !== asset;
      });
      if (film !== undefined) {
        tab.focusRow(film.id);
        return;
      }
      const kept = new Set(model.meta.assets.map((asset) => asset.id));
      const goneAsset = before.find((asset) => !kept.has(asset.id));
      const goneFilm = goneAsset === undefined ? null : filmOf(goneAsset.id);
      if (goneFilm !== null) {
        tab.focusRow(goneFilm);
        return;
      }
      const gone = before.findIndex((asset) => !kept.has(asset.id));
      if (gone >= 0) {
        tab.focusRowAt(gone);
        return;
      }
      const renamed = model.meta.assets.find(
        (asset) => before.find((each) => each.id === asset.id)?.label !== asset.label,
      );
      if (renamed !== undefined) {
        tab.focusName(renamed.id);
        return;
      }
      tab.focusRowAt(0);
    },
    silence: () => media.stop(),
    pages: {
      context,
      media,
      watch,
      films: slotFilms,
      view: slotView,
      upload: (file, place) => session.upload([file], place),
      dismiss: (place) => session.dismiss(place),
      pickName,
      name(id) {
        const asset = model.meta.assets.find((each) => each.id === id);
        return asset === undefined ? null : nameOf(asset);
      },
      listen(listener) {
        slotListeners.add(listener);
        return () => {
          slotListeners.delete(listener);
        };
      },
    },
    dispose() {
      slotListeners.clear();
      dialog?.close();
      stopRoom();
      session.dispose();
      media.dispose();
      deps.uploads.dispose();
    },
  };
}
