import type { Language } from '@open-northland/data';
import { ASSET_MAX_BYTES, MAX_PICTURE_SIDE } from '@open-northland/data/map-format';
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
import type { EditorDialog } from '../../../shell/dialog.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import { openFileDialog, openPicturePreview } from './dialogs.js';
import { createFileMedia } from './media.js';
import { createFileSession } from './session.js';
import { createFileSlot } from './slot.js';
import { createFilesTab, type FileRow } from './tab.js';
import { type FileWordsContext, fileName, fileSize, useText } from './words.js';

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
 * session's bytes, and a removal that asks while some place uses the file.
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
    changed: () => show(),
    // A refusal shows on „Pliki”, wherever the upload started (UI.md "File slot").
    refused: () => deps.open('files'),
  });
  const tab = createFilesTab(context, {
    add: (files) => session.upload(files, 'list'),
    dismiss: () => session.dismiss(),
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
    removeUnused: () => commit(removeUnusedAssets(model)),
    open: (use: AssetUse) => deps.open(use.kind === 'mapPicture' ? 'map' : 'pages'),
  });
  const slot = createFileSlot(context, words.map.picture, {
    pick: (id) => commit(setMapPicture(model, id)),
    upload: (file) => session.upload([file], 'mapPicture'),
  });

  function nameOf(asset: FileRow['asset']): string {
    return fileName(asset, session.uploadedName(asset.id), context());
  }

  function show(): void {
    if (!deps.shown()) return;
    const uses = assetUses(model);
    tab.show({
      kind: model.meta.kind,
      budget: assetBudget(model.meta),
      rows: model.meta.assets.map((asset) => ({
        asset,
        name: nameOf(asset),
        sourceBytes: session.sourceBytes(asset.id),
        uses: uses.get(asset.id) ?? [],
      })),
      pending: session.pending,
      error: session.error,
      playing: media.playing,
      caps: {
        picture: ASSET_MAX_BYTES['image/png'],
        side: MAX_PICTURE_SIDE,
        recording: ASSET_MAX_BYTES['audio/ogg'],
      },
    });
  }

  function remove(row: FileRow): void {
    const run = (): void => {
      if (media.playing === row.asset.id) media.stop();
      commit(removeAsset(model, row.asset.id));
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
    showSlot() {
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
      });
      return url;
    },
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
