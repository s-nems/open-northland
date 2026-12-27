/// <reference types="vite/client" />

/**
 * The bug report dialog, for a problem the game ran into and for a player's own report. Plain DOM on
 * `document.body`, so it works over the menu and the game and while the rest of the app is broken.
 * The stylesheet gives it the game's look; the inline styles keep it on screen and readable if the
 * stylesheet never arrived.
 */
import { REPORT_LIMITS, type ReportTrigger } from '@open-northland/data';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { isBrave } from '@open-northland/platform/browser-support';
import { servedByBrowser } from '@open-northland/platform/host';
import { attachmentList } from './attachment-list.js';
import {
  type AttachmentKind,
  hasWords,
  type PlayerInput,
  type ReportCase,
  shownNumber,
  uploadList,
} from './case.js';
import './dialog.css';
import { element } from './element.js';
import { reportPreview } from './preview.js';

/** Above the HUD's windows (2000), its verdict (2500) and the campaign's movies (10000). */
const DIALOG_Z_INDEX = '10100';
const ROOT_STYLE = [
  'position:fixed',
  `z-index:${DIALOG_Z_INDEX}`,
  'box-sizing:border-box',
  'max-height:calc(100vh - 32px)',
  'overflow:auto',
  'padding:18px 22px',
  'background:#182521',
  'color:#f0e6cf',
  'font:14px/1.45 var(--font-body,system-ui,sans-serif)',
  'border:1px solid #c9a262',
].join(';');
const PROBLEM_PLACE = 'top:16px;left:50%;transform:translateX(-50%);width:min(560px,calc(100vw - 32px))';
const MANUAL_PLACE = 'position:relative;width:min(600px,calc(100vw - 32px))';
const SHADE_STYLE = `position:fixed;inset:0;z-index:${DIALOG_Z_INDEX};display:grid;place-items:center;background:rgba(8,17,14,0.7)`;

/** The dialog's outermost element, which a modal opened later must leave usable. */
const REPORT_DIALOG_SELECTOR = '.on-report, .on-report-shade';

/** Whether `element` is a report dialog, which a modal that makes the rest of the page inert skips:
 *  the dialog may be the only way to say why the game broke. */
export function isReportDialog(element: Element): boolean {
  return element.matches(REPORT_DIALOG_SELECTOR);
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, a[href]';
/** Problems whose explanation already says they happened before this start. */
const SAID_EARLIER: ReadonlySet<ReportTrigger> = new Set(['renderer-gone']);

export interface ReportDialogOptions {
  readonly kase: ReportCase;
  readonly trigger: ReportTrigger;
  /** The problem happened before this page started, which a previous page or the desktop shell saw. */
  readonly previousSession: boolean;
  /** "Send error reports automatically" when the dialog opened. */
  readonly automatic: boolean;
  /** The session's automatic reports were used up, so this one waits for the player. */
  readonly limited: boolean;
  /** The game stopped for good; `ReportDialog.stopped` says so later. */
  readonly fatal: boolean;
  readonly onReload: () => void;
  /** Whether a part starts ticked, asked when the dialog first offers it. */
  readonly defaults: (kind: AttachmentKind) => boolean;
  /** `alsoHeld`: send the reports of the further problems along, after this one. */
  readonly onSend: (input: PlayerInput, alsoHeld: boolean) => void;
  readonly onDownload: (input: PlayerInput) => void;
  readonly onClose: () => void;
}

export interface ReportDialog {
  /** Further problems came while the dialog was open. */
  setMore(count: number): void;
  /** Their reports, waiting for this dialog's Send while automatic sending is off. */
  setHeld(held: readonly ReportCase[]): void;
  focus(): void;
  /** The game stopped for good: the dialog says so and offers a reload. */
  stopped(): void;
  close(): void;
}

let nextDialogId = 0;

export function openReportDialog(opts: ReportDialogOptions, api: string): ReportDialog {
  const copy = messages().bugReport;
  const { kase } = opts;
  const manual = kase.manual;
  const uid = `on-report-${++nextDialogId}`;
  const prior = document.activeElement;

  const root = element('section', `on-report ${manual ? 'on-report--manual' : 'on-report--problem'}`);
  root.style.cssText = `${ROOT_STYLE};${manual ? MANUAL_PLACE : PROBLEM_PLACE}`;
  root.setAttribute('role', manual ? 'dialog' : 'alertdialog');
  // The game's own keys leave a press inside a modal alone; a problem dialog never takes the focus by
  // itself, so it only holds the keys the player types into it.
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', `${uid}-title`);
  root.setAttribute('aria-describedby', `${uid}-intro`);
  root.tabIndex = -1;

  const head = element('header', 'on-report__head');
  const earlierError = opts.previousSession && opts.trigger === 'error';
  const title = element(
    'h2',
    'on-report__title',
    earlierError ? copy.earlierError.title : copy.titles[opts.trigger],
  );
  title.id = `${uid}-title`;
  const dismiss = element('button', 'on-report__dismiss', '×');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', copy.close);
  head.append(title, dismiss);

  const intro = element(
    'p',
    'on-report__intro',
    earlierError
      ? copy.earlierError.explanation
      : opts.previousSession && !SAID_EARLIER.has(opts.trigger)
        ? `${copy.earlierNote} ${copy.explanations[opts.trigger]}`
        : copy.explanations[opts.trigger],
  );
  intro.id = `${uid}-intro`;
  // Brave Shields have broken the game where every other browser ran it.
  if (!manual && isBrave()) intro.append(` ${messages().hud.crashBraveHint}`);

  const status = element('p', 'on-report__status');
  status.setAttribute('role', 'status');
  const more = element('p', 'on-report__more');
  more.hidden = true;

  const textLabel = element('label', 'on-report__label', manual ? copy.description : copy.comment);
  const text = element('textarea', 'on-report__text');
  text.id = `${uid}-text`;
  textLabel.htmlFor = text.id;
  text.rows = manual ? 5 : 3;
  text.maxLength = REPORT_LIMITS.comment;
  if (!manual) text.placeholder = copy.commentPlaceholder;
  const textHint = element('p', 'on-report__hint', copy.descriptionHint);
  textHint.id = `${uid}-text-hint`;
  if (manual) text.setAttribute('aria-describedby', textHint.id);
  const textError = element('p', 'on-report__error', copy.descriptionRequired);
  textError.hidden = true;

  const contactLabel = element('label', 'on-report__label', copy.contact);
  const contact = element('input', 'on-report__input');
  contact.id = `${uid}-contact`;
  contactLabel.htmlFor = contact.id;
  contact.type = 'text';
  contact.autocomplete = 'email';
  contact.maxLength = REPORT_LIMITS.contact;
  contact.placeholder = copy.contactPlaceholder;
  const contactHint = element('p', 'on-report__hint', copy.contactHint);

  const attachments = attachmentList(kase, opts.defaults);
  const files = attachments.root;
  const heldRow = element('label', 'on-report__file');
  const heldBox = element('input', 'on-report__check');
  heldBox.type = 'checkbox';
  heldBox.checked = true;
  const heldName = element('span', 'on-report__file-name');
  heldRow.append(heldBox, heldName);
  heldRow.hidden = true;
  files.append(heldRow);
  let held: readonly ReportCase[] = [];
  /** The held reports Send took along, for the preview after it. */
  let heldSent: readonly ReportCase[] = [];

  const preview = reportPreview(
    {
      sent: () =>
        kase.submitted ? [...kase.handedOver, ...heldSent.flatMap((other) => other.handedOver)] : null,
      pending: async () => {
        const uploads = await kase.compose(input());
        const others = heldBox.checked && !heldRow.hidden ? held : [];
        const light = others
          .map((other) => other.lightUpload())
          .filter((upload): upload is NonNullable<typeof upload> => upload !== null);
        return [...uploadList(uploads), ...light];
      },
    },
    api,
  );

  const privacy = element('p', 'on-report__privacy', copy.privacy);
  const actions = element('footer', 'on-report__actions');
  const button = (label: string, className: string): HTMLButtonElement => {
    const node = element('button', `on-report__button ${className}`, label);
    node.type = 'button';
    return node;
  };
  const reload = button(copy.reload, '');
  reload.hidden = true;
  reload.addEventListener('click', () => opts.onReload());
  const download = button(copy.download, '');
  const close = button(copy.close, '');
  const send = button(copy.send, 'on-report__button--primary');
  actions.append(reload, download, close, send);

  const form = element('div', 'on-report__form');
  form.append(
    textLabel,
    ...(manual ? [textHint] : []),
    text,
    textError,
    contactLabel,
    contact,
    contactHint,
    files,
    preview.root,
  );
  root.append(head, intro);
  // The desktop shell ships its own browser, so only the web app has one to suggest.
  if (!manual && servedByBrowser()) {
    root.append(element('p', 'on-report__hint', messages().deviceNotice.recommendedBrowser));
  }
  root.append(status, more, form, privacy, actions);

  const shade = manual ? element('div', 'on-report-shade') : null;
  if (shade !== null) {
    shade.style.cssText = SHADE_STYLE;
    shade.append(root);
    document.body.append(shade);
  } else document.body.append(root);

  const input = (): PlayerInput => ({
    comment: text.value,
    contact: contact.value,
    include: attachments.included(),
  });

  const statusText = (): string => {
    const number = kase.id === null ? '' : shownNumber(kase.id);
    switch (kase.delivery) {
      case 'preparing':
        return copy.status.preparing;
      case 'unsent':
        if (manual) return '';
        return opts.limited ? copy.status.limited : opts.automatic ? copy.status.sending : copy.status.unsent;
      case 'sent':
        if (manual || kase.additions === 'sent') return formatMessage(copy.thanks, { number });
        if (kase.submitted) return formatMessage(copy.status.sent, { number });
        return `${formatMessage(copy.status.sent, { number })} ${copy.additionsHint}`;
      default:
        return copy.status[kase.delivery];
    }
  };

  const paint = (): void => {
    status.textContent = statusText();
    status.hidden = status.textContent === '';
    status.dataset.state = kase.delivery;
    if (kase.additions !== 'none' && kase.additions !== 'sent')
      status.textContent = copy.additions[kase.additions];
    // A report takes one Send; it then shows how that went until the dialog closes.
    const finished = kase.submitted && !kase.busy;
    const blocked = ['preparing', 'full', 'rejected', 'expired', 'unsupported'].includes(kase.delivery);
    send.textContent = kase.firstPartOut() && !manual ? copy.sendAdditions : copy.send;
    send.disabled = blocked || kase.submitted || kase.busy;
    // A hidden button drops the focus to the page, whose keys go to the game.
    if (finished && document.activeElement === send) close.focus();
    send.hidden = finished;
    download.disabled = kase.delivery === 'preparing';
    text.readOnly = kase.submitted;
    contact.readOnly = kase.submitted;
    attachments.paint();
    preview.refresh();
  };

  text.addEventListener('input', () => {
    textError.hidden = true;
    preview.refresh();
  });
  contact.addEventListener('input', preview.refresh);
  files.addEventListener('change', paint);

  let closed = false;
  const unsubscribe = kase.onChange(paint);
  const finish = (): void => {
    if (closed) return;
    closed = true;
    unsubscribe();
    preview.dispose();
    // Read before the removal, which leaves the focus on the body.
    const focused = root.contains(document.activeElement);
    (shade ?? root).remove();
    if ((focused || manual) && prior instanceof HTMLElement && prior.isConnected) prior.focus();
    opts.onClose();
  };
  dismiss.addEventListener('click', finish);
  close.addEventListener('click', finish);
  download.addEventListener('click', () => opts.onDownload(input()));
  send.addEventListener('click', () => {
    const current = input();
    const wordless = manual ? text.value.trim() === '' : kase.needsWords() && !hasWords(current);
    if (wordless) {
      textError.textContent = manual ? copy.descriptionRequired : copy.countedNeedsWords;
      textError.hidden = false;
      text.focus();
      return;
    }
    const alsoHeld = heldBox.checked && !heldRow.hidden;
    heldSent = alsoHeld ? [...held] : [];
    heldRow.hidden = true;
    opts.onSend(current, alsoHeld);
  });

  root.addEventListener('keydown', (event) => {
    // The menu and the game never see a key typed into the dialog.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
    } else if (event.key === 'Tab') {
      const focusable = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  function stopped(): void {
    title.textContent = copy.fatalTitle;
    intro.textContent = copy.fatalExplanation;
    reload.hidden = false;
  }
  if (opts.fatal) stopped();
  paint();
  // A player who asked for the form starts typing; a problem never takes the keys from the game.
  if (manual) text.focus();

  return {
    setMore(count) {
      more.hidden = count === 0;
      more.textContent = formatMessage(pluralForm(count, copy.more, bcp47Tag()), { count });
    },
    setHeld(next) {
      held = [...next];
      // Once Send went, later problems wait for no Send.
      heldRow.hidden = held.length === 0 || kase.submitted;
      heldName.textContent = formatMessage(pluralForm(held.length, copy.alsoSendHeld, bcp47Tag()), {
        count: held.length,
      });
      preview.refresh();
    },
    focus() {
      (manual ? text : root).focus();
    },
    stopped,
    close: finish,
  };
}
