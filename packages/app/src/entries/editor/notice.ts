import { button, element, setTip, write } from '../../hud/dom/parts/dom.js';
import { attachTipLayer } from '../../hud/dom/parts/tip-layer.js';
import { mountHudDomRoot } from '../../hud/dom/root.js';
import { centralWindowPlacer, createHudWindow } from '../../hud/dom/window.js';
import { displayViewOf, uiScaleFor } from '../../hud/ui-scale.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { messages } from '../../i18n/index.js';
import { swapToEntry } from '../../launch.js';
import { menuSearch } from '../../view/params.js';
import { readStoredSettings } from '../../view/settings/store.js';
import { createTooltip } from '../../view/tooltip.js';

/** Design px, an editor design value. */
const NOTICE_WIDTH = 520;

/** A line of the notice: running text, or the small caps of a list such as the stages. */
export interface NoticeLine {
  readonly text: string;
  readonly kind: 'note' | 'list';
}

const LINE_CLASS: Readonly<Record<NoticeLine['kind'], string>> = {
  note: 'editor-notice__note',
  list: 'editor-notice__list',
};

/** A way out of the notice beside the menu's: its label and the entry it hands over to. */
export interface NoticeWay {
  readonly label: string;
  readonly search: string;
}

/** The editor's window over its backdrop, saying something in place of a map, with the way back to the
 *  menu: the button, and the close medallion; `way` puts a second way beside it. Esc never leaves the
 *  editor. */
export function showEditorNotice(
  canvas: HTMLCanvasElement,
  words: EditorMessages,
  lines: readonly NoticeLine[],
  way?: NoticeWay,
): void {
  const scale = uiScaleFor(
    displayViewOf(window.innerWidth, window.innerHeight),
    readStoredSettings().uiScaleFactor,
  );
  const root = mountHudDomRoot(scale);
  root.element.classList.add('editor');
  root.element.append(element('div', 'editor-backdrop'));
  canvas.hidden = true;

  const hud = messages().hud;
  const notice = createHudWindow(root.element, {
    title: words.shell.title,
    closeLabel: hud.shell.close,
    width: NOTICE_WIDTH,
  });
  const chip = createTooltip();
  const tips = attachTipLayer(notice.element, chip);
  const close = notice.element.querySelector<HTMLButtonElement>('.on-window__close');
  if (close !== null) setTip(close, hud.shell.close);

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
  const handOver = (search: string): void => {
    if (leaving) return;
    leaving = true;
    void swapToEntry(search, teardown).catch((err: unknown) => {
      // The close medallion hid the window; without it a failed load would leave no way out.
      leaving = false;
      notice.open();
      throw err; // installCrashCapture's unhandledrejection hook owns the reporting
    });
  };
  const toMenu = (): void => handOver(menuSearch());

  const back = button('on-button on-button--rounded');
  write(back, hud.returnToMenu);
  back.addEventListener('click', toMenu, { signal: leave.signal });
  for (const line of lines) {
    const node = element('p', LINE_CLASS[line.kind]);
    write(node, line.text);
    notice.body.append(node);
  }
  if (way !== undefined) {
    const other = button('on-button on-button--rounded');
    write(other, way.label);
    other.addEventListener('click', () => handOver(way.search), { signal: leave.signal });
    notice.body.append(other);
  }
  notice.body.append(back);
  notice.onDismiss(toMenu);
  notice.open();
  centralWindowPlacer(notice, root.element, NOTICE_WIDTH, { centred: true })();
  back.focus();
}
