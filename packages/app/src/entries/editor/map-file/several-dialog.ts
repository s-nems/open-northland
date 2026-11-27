import type { MapTextLanguage } from '@open-northland/data';
import { refusalText } from '../../../content/map/refusal-text.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import { listedEditorSeats } from '../check/sentence.js';
import { openEditorDialog } from '../shell/dialog.js';
import { shownMapText } from '../shell/map-text.js';
import { LOADING_DIALOG_WIDTH } from './choose-dialog.js';
import type { LoadedMap } from './original.js';
import { importFailureText } from './refusal.js';

export interface SeveralLoadedDeps {
  readonly words: EditorMessages;
  readonly scale: number;
  /** The picked file's or folder's name. */
  readonly name: string;
  readonly maps: readonly LoadedMap[];
  readonly tag: string;
  readonly language: MapTextLanguage;
  readonly closed: () => void;
}

/**
 * „Wczytano 2 z 3 map” (UI.md "Loading an original-format map", step 4): every map of the file or
 * folder, one the library took with how much of it did not carry over or changed, and whether the
 * game would refuse it, and one it did not with a dashed edge and why. What each conversion left out
 * is told in full when its map first opens.
 */
export function showSeveralLoaded(deps: SeveralLoadedDeps): void {
  const { words, maps } = deps;
  const own = words.mapFile.several;
  const done = maps.filter((map) => map.kind === 'stored').length;
  const dialog = openEditorDialog({
    title: formatMessage(pluralForm(maps.length, own.title, deps.tag), { done, count: maps.length }),
    subtitle: deps.name,
    width: LOADING_DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: deps.closed,
  });
  const note = element('p', 'editor-note');
  write(note, own.note);
  const list = element('ul', 'editor-mapfile__choices');
  for (const map of maps) {
    const item = element('li', 'editor-mapfile__choice');
    const name = element('b', 'editor-maptext');
    const lines: string[] = [];
    if (map.kind === 'stored') {
      write(name, shownMapText(localizedMapText(map.map.title, deps.language) ?? deps.name));
      const { lost, keptAsText, changed } = map.notes;
      lines.push(
        lost.length === 0 && keptAsText === 0 && changed.length === 0
          ? own.whole
          : formatMessage(own.notes, { lost: lost.length, kept: keptAsText, changed: changed.length }),
      );
      if (map.map.refused !== null)
        lines.push(
          formatMessage(own.draft, {
            reason: refusalText(map.map.refused, listedEditorSeats(map.map.players)),
          }),
        );
    } else {
      item.classList.add('editor-mapfile__choice--refused');
      write(name, map.folder);
      lines.push(
        map.kind === 'notStored'
          ? importFailureText(map.failure, words.mapFile, deps.tag)
          : messages().mapCatalogue.localImport.decode,
      );
    }
    item.append(
      name,
      ...lines.map((text) => {
        const line = element('span', '');
        write(line, text);
        return line;
      }),
    );
    list.append(item);
  }
  const foot = element('div', 'editor-dialog__foot');
  const ok = button('on-button on-button--primary');
  write(ok, own.ok);
  ok.addEventListener('click', () => dialog.close());
  foot.append(ok);
  dialog.body.append(note, list, foot);
  ok.focus();
}
