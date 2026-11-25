import { button, element, setTip, write } from '../../hud/dom/parts/dom.js';
import { attachTipLayer } from '../../hud/dom/parts/tip-layer.js';
import { mountHudDomRoot } from '../../hud/dom/root.js';
import { centralWindowPlacer, createHudWindow } from '../../hud/dom/window.js';
import { displayViewOf, uiScaleFor } from '../../hud/ui-scale.js';
import { type EditorMessages, loadEditorMessages } from '../../i18n/editor/index.js';
import { currentLocale, formatMessage, messages } from '../../i18n/index.js';
import { swapToEntry } from '../../launch.js';
import type { EntryRunner } from '../../routes.js';
import { menuSearch } from '../../view/params.js';
import { readStoredSettings } from '../../view/settings/store.js';
import { createTooltip } from '../../view/tooltip.js';
import './editor.css';

/** The `?editor` value naming the map to open; empty or absent opens the first screen. */
const EDITOR_PARAM = 'editor';
/** Design px, an editor design value. */
const PLACEHOLDER_WIDTH = 520;
const STAGE_SEPARATOR = ' · ';

function paragraph(className: string, text: string): HTMLParagraphElement {
  const node = element('p', className);
  write(node, text);
  return node;
}

function stageLine(words: EditorMessages): string {
  const { terrain, objects, players, rules, texts, check } = words;
  const stages = [terrain, objects, players, rules, texts, check].map((stage) => stage.name);
  return formatMessage(words.shell.stages, { stages: stages.join(STAGE_SEPARATOR) });
}

/** The `?editor` entry, its words loaded with it, so the screen it replaces holds the frame for both. */
export async function loadEditor(): Promise<EntryRunner> {
  const words = await loadEditorMessages(currentLocale());
  return (canvas, params) => renderEditor(canvas, params, words);
}

/** Until the editor draws maps it shows a placeholder naming what the address asks for, with the way
 *  back to the menu. */
function renderEditor(canvas: HTMLCanvasElement, params: URLSearchParams, words: EditorMessages): void {
  const mapId = params.get(EDITOR_PARAM) ?? '';
  const scale = uiScaleFor(
    displayViewOf(window.innerWidth, window.innerHeight),
    readStoredSettings().uiScaleFactor,
  );
  const root = mountHudDomRoot(scale);
  root.element.classList.add('editor');
  root.element.append(element('div', 'editor-backdrop'));
  canvas.hidden = true;

  const returnLabel = messages().hud.returnToMenu;
  const placeholder = createHudWindow(root.element, {
    title: words.shell.title,
    closeLabel: returnLabel,
    width: PLACEHOLDER_WIDTH,
  });
  const chip = createTooltip();
  const tips = attachTipLayer(placeholder.element, chip);
  const close = placeholder.element.querySelector<HTMLButtonElement>('.on-window__close');
  if (close !== null) setTip(close, returnLabel);

  const leave = new AbortController();
  const teardown = (): void => {
    leave.abort();
    tips.dispose();
    chip.destroy();
    root.dispose();
    canvas.hidden = false;
  };
  // The menu's module downloads before the handover, so a second press in between must not start another.
  let leaving = false;
  const toMenu = (): void => {
    if (leaving) return;
    leaving = true;
    void swapToEntry(menuSearch(), teardown).catch((err: unknown) => {
      // The close medallion hid the window; without it a failed load would leave no way out.
      leaving = false;
      placeholder.open();
      throw err; // installCrashCapture's unhandledrejection hook owns the reporting
    });
  };

  const back = button('on-button on-button--rounded');
  write(back, returnLabel);
  back.addEventListener('click', toMenu, { signal: leave.signal });
  placeholder.body.append(
    paragraph('editor-placeholder__note', words.shell.underConstruction),
    paragraph(
      'editor-placeholder__note',
      mapId === '' ? words.shell.firstScreen : formatMessage(words.shell.mapNamed, { map: mapId }),
    ),
    paragraph('editor-placeholder__stages', stageLine(words)),
    back,
  );
  placeholder.onDismiss(toMenu);
  placeholder.open();
  centralWindowPlacer(placeholder, root.element, PLACEHOLDER_WIDTH, { centred: true })();
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') toMenu();
    },
    { signal: leave.signal },
  );
  back.focus();
}
