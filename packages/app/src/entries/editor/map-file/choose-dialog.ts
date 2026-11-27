import type { MapTextLanguage } from '@open-northland/data';
import type { PreparedLocalImport } from '../../../content/local-import/convert.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import { openEditorDialog } from '../shell/dialog.js';
import { shownMapText } from '../shell/map-text.js';

/** The width of every dialog of loading a map, in design px: an editor design value. */
export const LOADING_DIALOG_WIDTH = 620;

export interface ChooseMapsDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane under it, which the dialog's own plane takes. */
  readonly scale: number;
  /** The picked file's or folder's name. */
  readonly name: string;
  readonly prepared: PreparedLocalImport;
  readonly tag: string;
  readonly language: MapTextLanguage;
}

/**
 * The maps of one file or folder (UI.md "Loading an original-format map", step 2): each with a
 * checkbox, all ticked, and „Wczytaj zaznaczone”, which stays held while none is ticked; a map folder
 * the conversion could not read stands below with why. Answers the places in `prepared.maps` of the
 * maps chosen, none when the author cancels.
 */
export function chooseConvertedMaps(deps: ChooseMapsDeps): Promise<readonly number[]> {
  const { words, prepared } = deps;
  const own = words.mapFile.choose;
  const count = prepared.maps.length + prepared.skipped.length;
  const chosen = new Set(prepared.maps.map((_, at) => at));
  let answer: readonly number[] = [];
  return new Promise((resolve) => {
    const dialog = openEditorDialog({
      title: own.title,
      subtitle: formatMessage(pluralForm(count, own.subtitle, deps.tag), { name: deps.name, count }),
      width: LOADING_DIALOG_WIDTH,
      scale: deps.scale,
      closeLabel: messages().hud.shell.close,
      // The primary button closes the dialog before it runs, so the answer is read a step later.
      closed: () => queueMicrotask(() => resolve(answer)),
      actions: {
        cancel: own.cancel,
        primary: {
          label: own.load,
          run: () => {
            answer = [...chosen].sort((a, b) => a - b);
          },
        },
      },
    });
    const note = element('p', 'editor-note');
    write(note, own.note);
    const list = element('ul', 'editor-mapfile__choices');
    const players = words.first.gameMaps.players;
    prepared.maps.forEach((map, at) => {
      const item = element('li', 'editor-mapfile__choice');
      const label = element('label', '');
      const box = element('input', '');
      box.type = 'checkbox';
      box.checked = true;
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(at);
        else chosen.delete(at);
        dialog.primary.disabled = chosen.size === 0;
      });
      const name = element('b', 'editor-maptext');
      const folder = prepared.source.record.maps[at]?.folder ?? map.record.mapId;
      write(name, shownMapText(localizedMapText(map.record.index.name, deps.language) ?? folder));
      const seats = (map.record.index.players ?? []).filter((slot) => slot.type !== 'none').length;
      const line = element('span', '');
      write(line, formatMessage(pluralForm(seats, players, deps.tag), { count: seats }));
      label.append(box, name, line);
      item.append(label);
      list.append(item);
    });
    for (const folder of prepared.skipped) {
      const item = element('li', 'editor-mapfile__choice editor-mapfile__choice--refused');
      const name = element('b', 'editor-maptext');
      write(name, folder);
      const line = element('span', '');
      write(line, formatMessage(own.unconverted, { reason: messages().mapCatalogue.localImport.decode }));
      item.append(name, line);
      list.append(item);
    }
    dialog.body.append(note, list);
  });
}
