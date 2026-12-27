import type { SaveSlotInfo, SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import { formatMessage, messages } from '@open-northland/i18n';
import { CLIENT_BUILD } from '@open-northland/platform/build-version';
import { GLYPH } from '@open-northland/ui/icons';
import { button } from '@open-northland/ui/parts/dom';
import { RecordedOnOtherBuild } from '@open-northland/world/session/recording/read';
import { decodeSaveText, type SaveBytes } from '@open-northland/world/session/save-files/codec';
import {
  parseReplayDocument,
  type ReplayDocument,
  replayRefusalOn,
  replaySlotKeyOf,
  replaySlotNameOf,
} from '@open-northland/world/session/save-files/replay';
import { type ReplayFile, readReplayFile } from '@open-northland/world/session/save-files/replay-file';
import type { LaunchEntry } from '../../../launch.js';
import { downloadStoredSave } from '../../../view/runtime/save-load/controller.js';
import { pickGameFile } from '../../../view/runtime/save-load/file-access.js';
import { pendingReplaySearch, storePendingReplay } from '../../../view/runtime/save-load/pending-store.js';
import type { ReplaySlotInfo } from '../../../view/runtime/save-load/replay-store.js';
import { browserReplayStore } from '../../../view/runtime/save-load/replay-store.js';
import { node } from '../dom.js';
import type { MenuScreen, MountedScreen } from '../model.js';
import { screenHead } from '../screen-head.js';
import { createSaveHandoff } from './handoff.js';
import { menuSavesPanel } from './panel.js';
import { lacksReplayMap, THIS_BUILD } from './replay-play.js';

/** The main menu's replay screen: the replay store's recordings, played back on the map entry. */
export function replaysScreen(open: (screen: MenuScreen) => void, launch: LaunchEntry): MountedScreen {
  const copy = messages().saveList;
  const errors = messages().hud.loadErrors;
  const store = browserReplayStore();
  const section = node('section', 'main-menu__screen');

  const play = button('on-button on-button--primary', GLYPH.next);
  play.append(copy.replayPlay);
  play.disabled = true;
  const exportButton = button('on-button', GLYPH.download);
  exportButton.append(copy.export);
  exportButton.disabled = true;
  const importButton = button('on-button', GLYPH.upload);
  importButton.append(copy.import);

  const panel = menuSavesPanel({
    store: replayStoreAsSaves(store),
    emptyHint: copy.emptyReplayHint,
    onSelect: (slot) => {
      // A replay another build recorded never plays: the button names why rather than starting a boot
      // that refuses itself.
      play.disabled = slot === null || slot.clientBuild !== CLIENT_BUILD;
      exportButton.disabled = slot === null;
    },
    onActivate: () => playSelected(),
    unplayableTag: (slot) =>
      slot.clientBuild === CLIENT_BUILD || slot.version === null || slot.version === undefined
        ? null
        : formatMessage(copy.replayOtherVersion, { version: slot.version }),
  });
  const { run } = panel;
  panel.actions.append(importButton, exportButton, play);

  const handOff = createSaveHandoff(launch, panel.signal);

  const playSelected = (): void =>
    run(async (progress) => {
      const slot = panel.browser.sheet.selected();
      if (slot === null) return null;
      const bytes = await store.read(slot.id).catch(() => null);
      if (bytes === null) {
        await panel.refresh();
        return errors.missing;
      }
      progress(copy.replayPreparing);
      let text: string;
      try {
        text = await decodeSaveText(bytes);
      } catch {
        return copy.replayCorrupt;
      }
      // A build cannot reproduce a run its build or content moved under; the shared header check
      // refuses it before the boot spends its time standing a world up.
      let document: ReplayDocument;
      try {
        document = parseReplayDocument(text);
      } catch {
        return copy.replayCorrupt;
      }
      if (replayRefusalOn(document, THIS_BUILD) !== null) {
        return formatMessage(copy.replayOtherVersion, { version: document.identity.gameVersion });
      }
      if (await lacksReplayMap(document)) return copy.replayNoMap;
      return handOff(() => storePendingReplay(bytes), pendingReplaySearch(slot.mapId ?? ''));
    });
  play.addEventListener('click', playSelected);

  exportButton.addEventListener('click', () =>
    run(async () => {
      const slot = panel.browser.sheet.selected();
      if (slot === null) return null;
      try {
        if ((await downloadStoredSave(panel.store, slot.id)) === 'missing') return errors.missing;
      } catch {
        return copy.exportFailed;
      }
      return formatMessage(copy.exported, { name: slot.name });
    }),
  );

  // A picked file is untrusted: the whole of it parses strict before anything of it is stored, and what
  // parses stands or falls in the list like any recorded one.
  importButton.addEventListener('click', () =>
    run(async () => {
      const file = await pickGameFile();
      if (file === null) return null;
      let replay: ReplayFile;
      try {
        replay = await readReplayFile(file.bytes, THIS_BUILD);
      } catch (err) {
        return err instanceof RecordedOnOtherBuild
          ? formatMessage(copy.replayOtherVersion, { version: err.version })
          : copy.replayCorrupt;
      }
      const { document, bytes } = replay;
      const { world, seed } = document.descriptor;
      const mapId = world.kind === 'map' ? world.mapId : '';
      try {
        await store.write(replaySlotKeyOf(document.startedAt, seed), bytes, {
          name: replaySlotNameOf(mapId, document.startedAt),
          mapId,
          untilTick: document.untilTick,
          seed,
          savedAt: document.savedAt,
          clientBuild: document.identity.clientBuild,
          gameVersion: document.identity.gameVersion,
        });
      } catch {
        return errors.storage;
      }
      await panel.refresh();
      return formatMessage(copy.imported, { name: file.name.replace(/\.(jsonl?\.gz|jsonl?|gz)$/, '') });
    }),
  );

  section.append(screenHead('replays', open), panel.element);
  void panel.refresh();
  return { element: section, dispose: panel.dispose };
}

/** A replay store read through the save slot's shape, so the menu's slot sheet lists, searches and
 *  deletes recordings like saves. Nothing writes a replay through it: captures name their own slots. */
function replayStoreAsSaves(store: {
  list(): Promise<readonly ReplaySlotInfo[]>;
  read(id: string): Promise<SaveBytes | null>;
  remove(id: string): Promise<void>;
}): SaveStore {
  return {
    list: async () =>
      (await store.list()).map(
        (slot): SaveSlotInfo => ({
          id: slot.id,
          name: slot.name,
          mapId: slot.mapId,
          // A recording plays a map's main world, which the map listings name.
          worldTitle: null,
          tick: slot.untilTick,
          entry: null,
          savedAt: slot.savedAt,
          seed: slot.seed,
          thumbnail: null,
          version: slot.gameVersion,
          clientBuild: slot.clientBuild,
        }),
      ),
    read: (id) => store.read(id),
    write: async () => undefined,
    remove: (id) => store.remove(id),
  };
}
