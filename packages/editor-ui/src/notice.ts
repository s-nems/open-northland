import { mountMenuBackdrop } from '@open-northland/client-shell/boot/menu-backdrop';
import type { SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { menuSearch } from '@open-northland/platform/url-params';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { mountHudDomRoot } from '@open-northland/ui/root';
import { centralWindowPlacer, createHudWindow } from '@open-northland/ui/window';
import type { EditorMessages } from './i18n/index.js';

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

/** The notice shown, which may say more once it is known. */
export interface EditorNotice {
  /** Adds `lines` below those it shows. */
  say(lines: readonly NoticeLine[]): void;
}

/** The editor's window over the menu's backdrop, saying something in place of a map, with the way back
 *  to the menu: the button, and the close medallion; `way` puts a second way beside it. Esc never
 *  leaves the editor. */
export function showEditorNotice(
  canvas: HTMLCanvasElement,
  words: EditorMessages,
  swap: SwapEntry,
  lines: readonly NoticeLine[],
  way?: NoticeWay,
): EditorNotice {
  const scale = uiScaleFor(
    displayViewOf(window.innerWidth, window.innerHeight),
    readStoredSettings().uiScaleFactor,
  );
  const root = mountHudDomRoot(scale);
  root.element.classList.add('editor');
  // Ends the menu's backdrop and the window's handlers as the notice hands the page over.
  const leave = new AbortController();
  mountMenuBackdrop(root.element, leave.signal);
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
    void swap(search, teardown).catch((err: unknown) => {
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
  const said = element('div', '');
  said.setAttribute('role', 'status');
  const say = (more: readonly NoticeLine[]): void => {
    for (const line of more) {
      const node = element('p', LINE_CLASS[line.kind]);
      write(node, line.text);
      said.append(node);
    }
  };
  say(lines);
  notice.body.append(said);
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
  return { say };
}
