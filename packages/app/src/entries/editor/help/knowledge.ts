import { paintedIcon } from '../../../hud/dom/icons.js';
import { loadStandaloneKnowledge, type StandaloneKnowledge } from '../../../hud/dom/knowledge/standalone.js';
import { createKnowledgeWindow, KNOWLEDGE_ART_PX } from '../../../hud/dom/knowledge/window.js';
import { element } from '../../../hud/dom/parts/dom.js';
import { messages } from '../../../i18n/index.js';
import { shellKeyOf } from '../shell/keys.js';
import { zoomKeyOf } from '../view/camera.js';

/** Whether a field holds typing: the shell decides again with its own reading, so none is assumed here. */
const NO_TYPING = (): boolean => false;

/**
 * „Otwórz Wiedzę”: the game's Knowledge window over the editor, built on its first opening, and the
 * keyboard in it. While it shows, the page names the game's objects by the game's own names, as the
 * menu's Knowledge does; once it closes, the editor's names come back and so does the keyboard, to the
 * control `closed` names.
 */
export interface EditorKnowledge {
  open(): void;
  /** Close the window, as the help opening over it does. */
  close(): void;
  /** The window while it shows, which Esc closes once its view takes no Esc of its own. */
  shown(): { close(): void } | undefined;
  dispose(): void;
}

/** A key pressed in Knowledge stays there, so the map behind it neither pans nor zooms: only the
 *  shell's own keys go on, and the page's own zoom is held off. */
function holdKeys(event: KeyboardEvent): void {
  if (shellKeyOf(event, NO_TYPING) !== null) return;
  if (zoomKeyOf(event) !== null) event.preventDefault();
  event.stopPropagation();
}

export function createEditorKnowledge(plane: HTMLElement, closed: () => void): EditorKnowledge {
  const copy = messages().hud.shell;
  // The window's own layer over the editor's frame, which holds the keys pressed in it.
  const layer = element('div', 'editor-knowledge');
  layer.addEventListener('keydown', holdKeys);
  plane.append(layer);
  let loaded: StandaloneKnowledge | null = null;
  let disposed = false;
  const window = createKnowledgeWindow({
    plane: layer,
    title: copy.nav.knowledge,
    art: paintedIcon('knowledge', KNOWLEDGE_ART_PX),
    closeLabel: copy.close,
    createView: async () => {
      // Closed while it first loads, it leaves the editor's names in place and loads again next time.
      const made = await loadStandaloneKnowledge(() => !disposed && window.isOpen());
      if (made === null) throw new Error('knowledge: closed before it read the game');
      loaded = made;
      return made.view;
    },
    // Each opening reads the game's names again, which the last closing put away.
    refresh: async () => loaded?.showNames(),
    buildingId: () => undefined,
  });
  const putAway = (): void => {
    loaded?.restoreNames();
    closed();
  };
  window.onDismiss(putAway);
  const close = (): void => {
    if (!window.isOpen()) return;
    window.close();
    putAway();
  };
  return {
    open() {
      window.show();
      // The window takes the keyboard itself as it opens, as a popover does.
      window.focus();
    },
    close,
    shown: () =>
      window.isOpen()
        ? {
            close() {
              if (!window.escape()) close();
            },
          }
        : undefined,
    dispose() {
      disposed = true;
      if (window.isOpen()) loaded?.restoreNames();
      window.dispose();
      layer.remove();
    },
  };
}
