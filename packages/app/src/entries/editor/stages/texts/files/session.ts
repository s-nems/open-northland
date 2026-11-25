import type { Asset, AssetId } from '@open-northland/data/map-format';
import { type AssetEditResult, type AssetPlace, addAsset, replaceAsset } from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { formatMessage } from '../../../../../i18n/index.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import type { ConvertedUpload } from '../../../uploads/protocol.js';
import { convertedText, type FileWordsContext, refusalText } from './words.js';

/** A recording that still converts, already a row of „Pliki”. */
export interface PendingUpload {
  readonly key: number;
  readonly name: string;
}

/**
 * The map's files as the session knows them beyond the map (UI.md „Pliki”): the recordings that
 * convert, the name and the size each file came with, which the format does not store, and the last
 * upload's refusal until it is dismissed or the next upload starts.
 */
export interface FileSession {
  readonly pending: readonly PendingUpload[];
  readonly error: string | null;
  uploadedName(id: AssetId): string | undefined;
  /** A file's bytes before its conversion, for one uploaded this session. */
  sourceBytes(id: AssetId): number | undefined;
  /** Converts each file and adds it, one step each once its conversion ends; with `place` the
   *  menu picture, the file entering the map and its place in one step. */
  upload(files: readonly File[], place: AssetPlace): void;
  /** Converts `file` and puts it in place of the map's file `id` wherever that is used. */
  replace(id: AssetId, file: File): void;
  dismiss(): void;
}

export interface FileSessionDeps {
  readonly model: MapModel;
  readonly history: History;
  readonly converter: UploadConverter;
  readonly words: () => FileWordsContext;
  readonly toast: (text: string) => void;
  /** The pending rows or the refusal changed. */
  readonly changed: () => void;
  /** An upload was refused, so its reason is the error to show. */
  readonly refused: () => void;
}

export function createFileSession(deps: FileSessionDeps): FileSession {
  const { model } = deps;
  const names = new Map<AssetId, string>();
  const sources = new Map<AssetId, number>();
  let pending: PendingUpload[] = [];
  let error: string | null = null;
  let nextKey = 0;

  const refuse = (text: string): void => {
    error = text;
    deps.changed();
    deps.refused();
  };

  /** Converts `file`, a row of „Pliki” while a recording does, then hands the stored entry on. */
  const converted = async (
    file: File,
    entered: (asset: Asset, upload: ConvertedUpload) => AssetEditResult,
  ): Promise<void> => {
    const key = nextKey++;
    // A picture converts too fast to show a row (UI.md „Pliki”).
    const row = file.type.startsWith('image/') ? null : { key, name: file.name };
    if (row !== null) pending = [...pending, row];
    error = null;
    deps.changed();
    const outcome = await deps.converter.convert(file);
    pending = pending.filter((each) => each !== row);
    if (outcome.kind === 'refused') {
      refuse(refusalText(file.name, outcome.refusal, deps.words()));
      return;
    }
    const { upload } = outcome;
    const stored =
      upload.kind === 'picture'
        ? { type: 'image/png' as const, bytes: upload.png }
        : { type: 'audio/ogg' as const, bytes: upload.ogg };
    const id = model.assetFiles.put(stored);
    const asset: Asset =
      upload.kind === 'picture'
        ? { id, type: 'image/png', bytes: upload.png.length, width: upload.width, height: upload.height }
        : { id, type: 'audio/ogg', bytes: upload.ogg.length };
    const known = model.meta.assets.some((each) => each.id === id);
    const result = entered(asset, upload);
    if ('refused' in result) {
      refuse(refusalText(file.name, result.refused, deps.words()));
      return;
    }
    if (!names.has(id)) names.set(id, file.name);
    if (!sources.has(id)) sources.set(id, file.size);
    commitDocumentEdit(model, deps.history, result.edit);
    const context = deps.words();
    const name = names.get(id) ?? file.name;
    deps.toast(
      known
        ? formatMessage(context.words.toasts.known, { name })
        : convertedText(file.name, upload, file.size, context),
    );
    deps.changed();
  };

  return {
    get pending() {
      return pending;
    },
    get error() {
      return error;
    },
    uploadedName: (id) => names.get(id),
    sourceBytes: (id) => sources.get(id),
    upload(files, place) {
      for (const file of files) void converted(file, (asset) => addAsset(model, asset, place));
    },
    replace(id, file) {
      void converted(file, (asset) => replaceAsset(model, id, asset));
    },
    dismiss() {
      error = null;
      deps.changed();
    },
  };
}
