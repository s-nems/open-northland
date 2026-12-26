import { el } from '@open-northland/client-shell/overlay';
import { formatClockTime, messages } from '@open-northland/i18n';
import { MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import { isFieldKey } from '@open-northland/ui/hotkeys';
import type { Rect } from '@open-northland/ui/layout/geometry';
import { navBeamRect } from '@open-northland/ui/layout/nav-beam';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import type { ChatDock, ResultChat } from '../../hud/dom/match-result.js';
import type { NetChatLine } from '../../hud/network/model.js';
import { nickColor } from '../../net/nick-color.js';

/** Lines kept on screen; older ones scroll off. */
const MAX_LINES = 8;
/** The log's column width in client px. */
const LOG_WIDTH_PX = 380;
/** Client px kept clear between the log and the viewport's side edges. */
const EDGE_CLEARANCE_PX = 12;
/** Design px between the navigation beam's top edge and the log's foot. */
const BEAM_GAP = 8;
/** Wall ms the log stays up after its newest line before it fades. */
const CHAT_LINGER_MS = 8000;
/** Wall ms the log takes to fade out. */
const FADE_MS = 600;
/** Over the canvas and the perf readout; the system menu and every dialog sit above. */
const CHAT_Z_INDEX = '60';
const LOG_STYLE = [
  'display:flex',
  'flex-direction:column',
  'justify-content:flex-end',
  'gap:2px',
  'color:#e8dcc0',
  'font:13px/1.35 var(--font-body)',
  'text-shadow:0 1px 2px rgba(0,0,0,0.9)',
  'pointer-events:none',
].join(';');
const LINES_STYLE = [
  'display:flex',
  'flex-direction:column',
  'justify-content:flex-end',
  'gap:2px',
  'min-height:0',
  `transition:opacity ${FADE_MS}ms`,
].join(';');
const TIME_STYLE =
  'margin-right:6px;opacity:0.7;font-size:11px;font-variant-numeric:tabular-nums lining-nums';
const INPUT_STYLE = [
  'flex:none',
  'box-sizing:border-box',
  'width:100%',
  'margin-top:6px',
  'padding:6px 8px',
  'background:rgba(20,16,12,0.92)',
  'color:#e8dcc0',
  'font:inherit',
  'border:1px solid rgba(138,116,74,0.7)',
  'border-radius:5px',
  'pointer-events:auto',
].join(';');

export interface ChatPanel extends ResultChat {
  /** Once a frame: take the room's newest lines (the same `version` twice costs nothing), show the log
   *  while a line is fresh or the line is open, and follow the beam. */
  refresh(chat: readonly NetChatLine[], version: number): void;
  /** Hide the log over the game while the network window shows the whole chat; hiding closes the line,
   *  since the window's own field is the chat while it is open. */
  setHidden(hidden: boolean): void;
  dispose(): void;
}

export interface ChatPanelDeps {
  /** The HUD's scale: client px per design px. */
  readonly scale: () => number;
  /** The navigation beam's box in client px. */
  readonly beam: () => Rect;
  /** Absent for a log nobody can add to, a replay's: Enter opens no line. */
  readonly onSend?: (text: string) => void;
  /** Whether anybody takes a line now; absent, always. While nobody does Enter brings up the log alone, and
   *  a line begun before keeps its words. */
  readonly heard?: () => boolean;
  /** Wall ms; the lines linger by it. */
  readonly now?: () => number;
}

/** The navigation beam's box in client px at the HUD's `scale`: the HUD plane is the viewport at 1 / scale
 *  design px, and the beam stands centred on its foot. */
export function navBeamBox(scale: number): Rect {
  const beam = navBeamRect({ width: window.innerWidth / scale, height: window.innerHeight / scale }, 1);
  return { x: beam.x * scale, y: beam.y * scale, w: beam.w * scale, h: beam.h * scale };
}

/** Where the log stands, in client px from the viewport's left and bottom edges. */
export interface ChatLogPlacement {
  readonly left: number;
  readonly bottom: number;
  readonly width: number;
}

/** A fixed-width column centred on the beam's axis, its foot a gap above the beam's top, narrowed and
 *  slid only as far as the viewport's side edges demand. */
function chatLogPlacement(
  viewport: { readonly width: number; readonly height: number },
  beam: Rect,
  scale: number,
): ChatLogPlacement {
  const width = Math.max(0, Math.min(LOG_WIDTH_PX, viewport.width - 2 * EDGE_CLEARANCE_PX));
  const centred = Math.round(beam.x + beam.w / 2 - width / 2);
  const left = Math.max(EDGE_CLEARANCE_PX, Math.min(centred, viewport.width - EDGE_CLEARANCE_PX - width));
  return { left, bottom: Math.round(viewport.height - beam.y + BEAM_GAP * scale), width };
}

/** True for a keydown the page itself owns: not typed into a field or answered on a button. */
function fromThePage(event: KeyboardEvent): boolean {
  const target = event.target;
  return !(target instanceof HTMLElement) || target === document.body || target instanceof HTMLCanvasElement;
}

/** The chat above the navigation beam: the line Enter opens in a fixed slot at the column's foot, and
 *  the log stacking upward from it, which shows while a line is fresh or the line is open. */
export function mountChatPanel(deps: ChatPanelDeps): ChatPanel {
  const copy = messages().net;
  const now = deps.now ?? (() => performance.now());
  const log = el('div', LOG_STYLE);
  const lines = el('div', LINES_STYLE);
  const input = el('input', INPUT_STYLE);
  log.append(lines);
  if (deps.onSend !== undefined) log.append(input);
  let docked: ChatDock | null = null;
  let placed = '';
  const position = (): void => {
    if (docked !== null) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = chatLogPlacement(viewport, deps.beam(), deps.scale());
    const key = `${next.left},${next.bottom},${next.width}`;
    if (key === placed) return;
    placed = key;
    log.style.left = `${next.left}px`;
    log.style.bottom = `${next.bottom}px`;
    log.style.width = `${next.width}px`;
  };
  const place = (): void => {
    placed = '';
    Object.assign(
      log.style,
      docked === null
        ? { position: 'fixed', height: '', zIndex: CHAT_Z_INDEX }
        : { position: 'static', height: '100%', width: '100%', zIndex: '' },
    );
    // What the end screen has no room for goes at the top, where the oldest lines are.
    lines.style.overflow = docked === null ? '' : 'hidden';
    (docked?.place ?? document.body).append(log);
    position();
  };
  place();
  log.setAttribute('role', 'log');
  input.type = 'text';
  quietTextField(input);
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = copy.chatPlaceholder;
  input.setAttribute('aria-label', copy.chatPlaceholder);
  // The closed line keeps its slot, so opening it never moves the log.
  input.style.visibility = 'hidden';

  let behindWindow = false;
  let disposed = false;
  let lineOpen = false;
  let lastLineAt = Number.NEGATIVE_INFINITY;
  let linesShown = true;
  const showLines = (): void => {
    const shown = lineOpen || now() - lastLineAt < CHAT_LINGER_MS;
    if (shown === linesShown) return;
    linesShown = shown;
    lines.style.opacity = shown ? '1' : '0';
  };
  showLines();
  const setLineOpen = (open: boolean): void => {
    lineOpen = open;
    const held = document.activeElement === input;
    input.style.visibility = open ? 'visible' : 'hidden';
    if (open) {
      input.focus();
    } else {
      input.value = '';
      input.blur();
      if (held) docked?.rest.focus({ preventScroll: true });
    }
    showLines();
  };
  const heard = (): boolean => deps.heard?.() ?? true;
  const openLine = (): void => {
    if (deps.onSend === undefined) return;
    if (lineOpen || heard()) {
      setLineOpen(true);
      return;
    }
    lastLineAt = now();
    showLines();
  };
  const onPageKey = (event: KeyboardEvent): void => {
    if (behindWindow || docked !== null || event.key !== 'Enter' || lineOpen || !fromThePage(event)) return;
    event.preventDefault();
    openLine();
  };
  input.addEventListener('keydown', (event) => {
    // The keys the line keeps stay off the page: Escape would open the system menu, Enter reopen the
    // line. An arrow it has no use for scrolls the map. The end screen answers a Tab, which leads into it.
    if (isFieldKey(event) && !(docked !== null && event.key === 'Tab')) event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setLineOpen(false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const text = input.value.trim();
      if (text.length > 0 && !heard()) return;
      if (text.length > 0) deps.onSend?.(text);
      setLineOpen(false);
    }
  });
  if (deps.onSend !== undefined) document.addEventListener('keydown', onPageKey);
  const cover = (): void => {
    const covered = behindWindow && docked === null;
    if (covered && lineOpen) setLineOpen(false);
    log.style.display = covered ? 'none' : 'flex';
  };

  let shownVersion = -1;
  return {
    refresh(chat, version): void {
      position();
      if (version !== shownVersion) {
        if (version > shownVersion && chat.length > 0) lastLineAt = now();
        shownVersion = version;
        lines.replaceChildren(...chat.slice(-MAX_LINES).map(lineRow));
      }
      showLines();
    },
    setHidden(hidden): void {
      if (hidden === behindWindow) return;
      behindWindow = hidden;
      cover();
    },
    typing: () => lineOpen,
    open: openLine,
    close(): boolean {
      if (!lineOpen) return false;
      setLineOpen(false);
      return true;
    },
    dock(next): void {
      // A game taken down puts its result away after the chat.
      if (disposed) return;
      const held = document.activeElement === input;
      const { selectionStart, selectionEnd } = input;
      docked = next;
      place();
      cover();
      // An element that moves loses the keys.
      if (!held || !lineOpen) return;
      input.focus();
      input.setSelectionRange(selectionStart, selectionEnd);
    },
    dispose(): void {
      disposed = true;
      document.removeEventListener('keydown', onPageKey);
      log.remove();
    },
  };
}

function lineRow(line: NetChatLine): HTMLDivElement {
  const row = el('div', `overflow-wrap:anywhere;${line.from === null ? 'opacity:0.75' : ''}`);
  row.append(el('span', TIME_STYLE, formatClockTime(line.at)));
  if (line.from !== null) {
    const color = line.color === undefined ? '' : `;color:${nickColor(line.color, 'dark')}`;
    row.append(el('span', `font-weight:700${color}`, `${line.from}: `));
  }
  row.append(document.createTextNode(line.text));
  return row;
}
