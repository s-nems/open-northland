import type { Language } from '@open-northland/data';
import { ASSET_MAX_BYTES, type Asset, MAX_PICTURE_SIDE } from '@open-northland/data/map-format';
import {
  type AssetUse,
  assetBudget,
  assetUses,
  removeAsset,
  removeUnusedAssets,
  setMapPicture,
} from '@open-northland/editor/assets';
import { commitDocumentEdit, type DocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import { openFileDialog, openPicturePreview } from './dialogs.js';
import { createFileMedia } from './media.js';
import { createFileSession } from './session.js';
import { createFileSlot } from './slot.js';
import { createFilesTab, type FileRow } from './tab.js';
import { type FileWordsContext, fileName, fileSize, sourceText, useText } from './words.js';

/** A tab of the Texts stage that the files lead to. */
export type FilesLeadTo = 'map' | 'pages' | 'files';

export interface FilesPanelDeps {
  readonly words: EditorMessages['texts'];
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  readonly model: MapModel;
  readonly history: History;
  readonly uploads: UploadConverter;
  readonly scale: () => number;
  readonly toast: (text: string) => void;
  /** Opens a tab of the stage: a use's place, or „Pliki” on a refusal. */
  readonly open: (tab: FilesLeadTo) => void;
  /** Whether „Pliki” is the open tab, the only time it is drawn. */
  readonly shown: () => boolean;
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
  dispose(): void;
}

/**
 * The map's files of the Texts stage (UI.md „Pliki”, "File slot"): uploads through the session,
 * every edit one undo step through the assets model, a preview or a recording played from the
 * session's bytes, a removal that asks while some place uses the file, and the keyboard put on the
 * next sensible control after each of them.
 */
export function createFilesPanel(deps: FilesPanelDeps): FilesPanel {
  const { model, history, words } = deps;
  const own = words.files;
  const context = (): FileWordsContext => ({ words: own, names: deps.names, localeTag: deps.localeTag });
  let dialog: EditorDialog | null = null;
  const closed = (): void => {
    dialog = null;
  };
  const commit = (edit: DocumentEdit): void => commitDocumentEdit(model, history, edit);

  const media = createFileMedia(model.assetFiles, () => show());
  const session = createFileSession({
    model,
    history,
    converter: deps.uploads,
    words: context,
    toast: deps.toast,
    changed: () => {
      show();
      showSlot();
    },
    refused(anchor) {
      if (anchor === 'slot') {
        showSlot();
        slot.focusRefusal();
      } else deps.open('files');
    },
    replaced(id) {
      show();
      tab.focusRow(id, 'replace');
    },
  });
  const tab = createFilesTab(context, {
    add: (files) => session.upload(files, { kind: 'list' }),
    dismiss() {
      session.dismiss();
      tab.focusAdd();
    },
    preview(row) {
      const url = media.url(row.asset.id);
      if (url === null || row.asset.type !== 'image/png') return;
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
    replace: (row, file) => session.replace(row.asset.id, file),
    remove,
    removeUnused() {
      const edit = removeUnusedAssets(model);
      commit(edit);
      show();
      const { count } = edit.step.params;
      if (typeof count === 'number' && count > 0) {
        deps.toast(formatMessage(pluralForm(count, own.toasts.removedUnused, deps.localeTag), { count }));
      }
      tab.focusAt(0, 'remove');
    },
    open(use: AssetUse) {
      if (use.kind === 'mapPicture') {
        deps.open('map');
        slot.focus();
      } else deps.open('pages');
    },
  });
  const slot = createFileSlot(context, words.map.picture, {
    pick: (id) => {
      const picked = model.meta.assets.find((asset) => asset.id === id);
      commit(setMapPicture(model, id, picked === undefined ? own.slot.none : nameOf(picked)));
    },
    upload: (file) => session.upload([file], { kind: 'mapPicture' }),
    dismiss() {
      session.dismiss();
      slot.focus();
    },
  });

  function nameOf(asset: Asset): string {
    return fileName(asset, session.source(asset.id)?.name, context());
  }

  function show(): void {
    if (!deps.shown()) return;
    const uses = assetUses(model);
    const replacing = new Set(session.pending.flatMap((upload) => upload.replacing ?? []));
    const listed = session.refusals.filter((note) => note.anchor.kind === 'list').map((note) => note.text);
    tab.show({
      kind: model.meta.kind,
      budget: assetBudget(model.meta),
      rows: model.meta.assets.map((asset) => ({
        asset,
        name: nameOf(asset),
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

  function showSlot(): string | null {
    const { picture } = model.meta;
    const url = picture === undefined ? null : media.url(picture);
    slot.show({
      choices: model.meta.assets.flatMap((asset) =>
        asset.type === 'image/png'
          ? [{ id: asset.id, name: nameOf(asset), size: fileSize(asset.bytes, context()) }]
          : [],
      ),
      chosen: picture ?? null,
      url,
      converting: session.pending.some((upload) => upload.place.kind === 'mapPicture'),
      refusals: session.refusals.filter((note) => note.anchor.kind === 'slot').map((note) => note.text),
    });
    return url;
  }

  function remove(row: FileRow): void {
    const index = model.meta.assets.findIndex((asset) => asset.id === row.asset.id);
    const run = (): void => {
      if (media.playing === row.asset.id) media.stop();
      commit(removeAsset(model, row.asset.id, row.name));
      show();
      tab.focusAt(index, 'remove');
    };
    if (row.uses.length === 0) {
      run();
      return;
    }
    dialog = openFileDialog({
      words: own.removeDialog,
      name: row.name,
      uses: row.uses.map((use) => useText(use, context())).join(own.usesJoiner),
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
    dispose() {
      dialog?.close();
      media.dispose();
      deps.uploads.dispose();
    },
  };
}
