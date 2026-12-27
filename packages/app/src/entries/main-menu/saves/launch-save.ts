import { listedMapChanged } from '@open-northland/client-shell/runtime/save-load/map-rules';
import type { SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { servedMap } from '@open-northland/content/map-source/index';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { messages } from '@open-northland/i18n';
import { decodeSaveText, type SaveBytes } from '@open-northland/world/session/save-files/codec';
import { evaluateSaveDocument } from '../../../view/runtime/save-load/evaluate.js';
import { storePendingLoad } from '../../../view/runtime/save-load/pending-store.js';
import { relaunchSearch } from '../../../view/runtime/save-load/relaunch.js';
import type { SaveHandoff } from './handoff.js';

/** Validate, stage, and hand the document to the save's own entry; a returned string is the
 *  rejection to show. */
export async function launchSaveText(
  handOff: SaveHandoff,
  contents: string,
  raw: SaveBytes,
): Promise<string | null> {
  const errors = messages().hud.loadErrors;
  const evaluated = evaluateSaveDocument(contents);
  if (!evaluated.ok) return errors[evaluated.reason];
  const { header } = evaluated.save;
  // The entry boots on this build's content, which no other content version restores onto.
  if (header.irVersion !== IR_VERSION) return errors.wrongContent;
  const mapRules = header.mapId === null ? null : (await servedMap(header.mapId)).rules;
  if (listedMapChanged(header, mapRules)) return errors.mapChanged;
  const search = relaunchSearch(header);
  if (search === null) return errors.corrupt;
  return handOff(() => storePendingLoad(raw), targetSearch(search));
}

/** {@link launchSaveText} for a stored slot; `onRead` runs once its bytes are in hand. */
export async function launchStoredSave(
  handOff: SaveHandoff,
  store: Pick<SaveStore, 'read'>,
  id: string,
  onRead: () => void,
): Promise<string | null> {
  const errors = messages().hud.loadErrors;
  const bytes = await store.read(id).catch(() => null);
  if (bytes === null) return errors.missing;
  onRead();
  let contents: string;
  try {
    contents = await decodeSaveText(bytes);
  } catch {
    return errors.corrupt;
  }
  return launchSaveText(handOff, contents, bytes);
}
