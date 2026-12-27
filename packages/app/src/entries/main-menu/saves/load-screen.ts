import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button } from '@open-northland/ui/parts/dom';
import type { LaunchEntry } from '../../../launch.js';
import { downloadStoredSave } from '../../../view/runtime/save-load/controller.js';
import { type PickedSaveFile, pickSaveFile } from '../../../view/runtime/save-load/file-access.js';
import { node } from '../dom.js';
import type { MenuScreen, MountedScreen } from '../model.js';
import { screenHead } from '../screen-head.js';
import { createSaveHandoff } from './handoff.js';
import { launchSaveText, launchStoredSave } from './launch-save.js';
import { menuSavesPanel } from './panel.js';

/** The main menu's load screen: the save store's slots, launched into their own worlds. */
export function loadScreen(open: (screen: MenuScreen) => void, launch: LaunchEntry): MountedScreen {
  const copy = messages().saveList;
  const errors = messages().hud.loadErrors;
  const section = node('section', 'main-menu__screen');

  const load = button('on-button on-button--primary', GLYPH.next);
  load.append(copy.load);
  load.disabled = true;
  const exportButton = button('on-button', GLYPH.download);
  exportButton.append(copy.export);
  exportButton.disabled = true;
  const fromFile = button('on-button', GLYPH.upload);
  fromFile.append(copy.fromFile);

  const panel = menuSavesPanel({
    emptyHint: copy.emptyLoadHint,
    onSelect: (slot) => {
      load.disabled = slot === null;
      exportButton.disabled = slot === null;
    },
    onActivate: () => loadSelected(),
  });
  const { run, store, browser } = panel;
  panel.leading.append(fromFile);
  panel.actions.append(exportButton, load);

  const handOff = createSaveHandoff(launch, panel.signal);

  function loadSelected(): void {
    run(async (progress) => {
      const slot = browser.sheet.selected();
      if (slot === null) return null;
      const refused = await launchStoredSave(handOff, store, slot.id, () => progress(copy.loading));
      // A slot that vanished under the screen must leave the list with its message.
      if (refused === errors.missing) await panel.refresh();
      return refused;
    });
  }
  load.addEventListener('click', loadSelected);

  fromFile.addEventListener('click', () =>
    run(async (progress) => {
      let picked: PickedSaveFile | null;
      try {
        picked = await pickSaveFile();
      } catch {
        return errors.corrupt;
      }
      if (picked === null) return null;
      progress(copy.loading);
      return launchSaveText(handOff, picked.contents, picked.raw);
    }),
  );

  exportButton.addEventListener('click', () =>
    run(async () => {
      const slot = browser.sheet.selected();
      if (slot === null) return null;
      try {
        if ((await downloadStoredSave(store, slot.id)) === 'missing') return errors.missing;
      } catch {
        return copy.exportFailed;
      }
      return formatMessage(copy.exported, { name: slot.name });
    }),
  );

  section.append(screenHead('load', open), panel.element);
  void panel.refresh();
  return { element: section, dispose: panel.dispose };
}
