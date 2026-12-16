import { type EnvelopeWriter, MAX_MAP_TRANSFER_BYTES } from '@open-northland/content/transfer/index';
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
import { countText } from '@open-northland/i18n';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetKindOf,
  type BriefingDocument,
  isPictureAsset,
  MAX_PICTURE_SIDE,
  type MetaDocument,
  type PageId,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { EditorDialog } from '../../../controls/dialog.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import { placeText } from '../row-words.js';
import { openFileDialog, openPicturePreview } from './dialogs.js';
import { createFileMedia, type FileMedia } from './media.js';
import { createRoomSize } from './room-size.js';
import {
  createFileSession,
  type PageFileUse,
  type PageSlotPlace,
  type SlotPlace,
  samePlace,
} from './session.js';
import { createFileSlot, type FileSlotView } from './slot.js';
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
  readonly envelopes: EnvelopeWriter;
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
  /** How a page of scope `subMap` is named where the author reads it. */
  readonly pageName: (subMap: SubMapId | null, page: PageId) => string;
}

/** The map's files as a page of „Odprawy” takes them: its slots, and the pictures and recordings its
 *  preview shows and plays. */
export interface PageFiles {
  readonly context: () => FileWordsContext;
  readonly media: FileMedia;
  /** How the slot that holds `chosen` and uploads into `place` stands. */
  view(chosen: AssetId | null, place: SlotPlace): FileSlotView;
  upload(file: File, place: SlotPlace): void;
  /** Dismisses the refusals slot `place` shows. */
  dismiss(place: SlotPlace): void;
  /** How the step that puts file `id`, or none, in `place` names it. */
  pickName(place: SlotPlace, id: AssetId | null): string;
  /** How the map's file `id` is named where the author reads it; null for a file the map lacks. */
  name(id: AssetId): string | null;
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
    placeName: (use) =>
      use.kind === 'rule'
        ? placeText(
            { kind: 'rule', rule: use.rule, number: use.number, label: use.label },
            use.subMap,
            model,
            {
              texts: words,
              shell: deps.shell,
            },
          )
        : use.subMap === null
          ? words.files.uses.mapMusic
          : placeText({ kind: 'subMap', subMap: use.subMap }, null, model, {
              texts: words,
              shell: deps.shell,
            }),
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

  // A measure lands at any time, a preview open or not: only the bar follows it.
  const roomSize = createRoomSize(model, deps.envelopes, showRoom);
  const media = createFileMedia(model.assetFiles, () => {
    show();
    deps.slotsChanged();
  });
  const session = createFileSession({
    model,
    history,
    converter: deps.uploads,
    words: context,
    shell: deps.shell,
    nameOf,
    toast: deps.toast,
    changed: () => {
      show();
      showSlot();
      deps.slotsChanged();
    },
    refused(anchor) {
      if (anchor.kind !== 'slot') {
        deps.open('files');
        tab.focusRefusal(anchor.kind === 'row' ? anchor.asset : null);
      } else if (anchor.place.kind === 'mapPicture') {
        showSlot();
        slot.focusRefusal();
      } else if (anchor.place.kind === 'music') deps.musicRefused();
      else deps.pageRefused(anchor.place);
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
  const tab = createFilesTab(context, {
    add: (files) => session.upload(files, { kind: 'list' }),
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
      } else if (use.kind === 'music') deps.open('map');
      else if (use.kind === 'rule') deps.openRule(use.subMap, use.rule);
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

  function show(): void {
    if (!deps.shown()) return;
    const { uses } = namers();
    const replacing = new Set(session.pending.flatMap((upload) => upload.replacing ?? []));
    const listed = session.refusals.filter((note) => note.anchor.kind === 'list').map((note) => note.text);
    tab.show({
      kind: model.editor.kind,
      budget: assetBudget(model.meta),
      room: roomView(),
      rows: model.meta.assets.map((asset) => ({
        asset,
        name: nameOf(asset),
        fallback: fallbackOf(asset),
        label: asset.label ?? '',
        uploaded: uploadedBeside(asset),
        source: sourceText(session.source(asset.id), asset, context()),
        uses: uses.get(asset.id) ?? [],
        held: model.assetFiles.get(asset.id) !== undefined,
        replacing: replacing.has(asset.id),
        refusal:
          session.refusals.find((note) => note.anchor.kind === 'row' && note.anchor.asset === asset.id)
            ?.text ?? null,
      })),
      pending: session.pending,
      refusals: listed,
      playing: media.playing,
      caps: {
        picture: ASSET_MAX_BYTES['image/png'],
        side: MAX_PICTURE_SIDE,
        recording: ASSET_MAX_BYTES['audio/ogg'],
      },
    });
  }

  function roomView(): FilesTabView['room'] {
    return { size: roomSize.current(), maxBytes: MAX_MAP_TRANSFER_BYTES, missing: missingName() };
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
    const fits = choices.some((asset) => asset.id === chosen);
    return {
      choices: choices.map((asset) => ({
        id: asset.id,
        name: nameOf(asset),
        size: fileSize(asset.bytes, context()),
      })),
      chosen,
      url: chosen !== null && fits ? media.url(chosen) : null,
      converting: session.pending.some((upload) => samePlace(upload.place, place)),
      refusals: session.refusals.flatMap((note) =>
        note.anchor.kind === 'slot' && samePlace(note.anchor.place, place) ? [note.text] : [],
      ),
      playing: chosen !== null && media.playing === chosen,
    };
  }

  function pickName(place: SlotPlace, id: AssetId | null): string {
    const picked = model.meta.assets.find((asset) => asset.id === id);
    if (picked !== undefined) return nameOf(picked);
    return placeKind(place) === 'recording' ? own.slot.noRecording : own.slot.none;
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
        tab.focusRow(came.id);
        return;
      }
      const kept = new Set(model.meta.assets.map((asset) => asset.id));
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
      view: slotView,
      upload: (file, place) => session.upload([file], place),
      dismiss: (place) => session.dismiss(place),
      pickName,
      name(id) {
        const asset = model.meta.assets.find((each) => each.id === id);
        return asset === undefined ? null : nameOf(asset);
      },
    },
    dispose() {
      dialog?.close();
      roomSize.dispose();
      media.dispose();
      deps.uploads.dispose();
    },
  };
}
