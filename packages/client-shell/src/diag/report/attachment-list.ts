import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import type { AttachmentKind, ReportCase } from './case.js';
import { element } from './element.js';

const KIB = 1024;
const MIB = KIB * KIB;
const ATTACHMENT_ORDER: readonly AttachmentKind[] = ['commands', 'settings', 'screenshot', 'save'];

export function formatSize(bytes: number): string {
  const copy = messages().bugReport;
  const tag = bcp47Tag();
  if (bytes < MIB) {
    const size = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(
      Math.max(1, Math.ceil(bytes / KIB)),
    );
    return formatMessage(copy.sizeKb, { size });
  }
  const size = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(bytes / MIB);
  return formatMessage(copy.sizeMb, { size });
}

export interface AttachmentList {
  readonly root: HTMLFieldSetElement;
  /** The parts offered and ticked. */
  included(): Record<AttachmentKind, boolean>;
  /** Offers what the case holds now, each part with its size and what keeps it from being chosen. */
  paint(): void;
}

/** The parts of `kase` the player may send along. `defaults` says whether one starts ticked, asked when
 *  it is first offered. */
export function attachmentList(
  kase: ReportCase,
  defaults: (kind: AttachmentKind) => boolean,
): AttachmentList {
  const copy = messages().bugReport;
  const root = element('fieldset', 'on-report__files');
  root.append(element('legend', 'on-report__legend', copy.attachments));
  const entries = ATTACHMENT_ORDER.map((kind) => {
    const row = element('label', 'on-report__file');
    const box = element('input', 'on-report__check');
    box.type = 'checkbox';
    const size = element('span', 'on-report__size');
    const note = element('span', 'on-report__note');
    row.append(box, element('span', 'on-report__file-name', copy.attachment[kind]), size, note);
    row.hidden = true;
    root.append(row);
    return { kind, row, box, size, note };
  });
  const included = (): Record<AttachmentKind, boolean> =>
    Object.fromEntries(entries.map(({ kind, row, box }) => [kind, !row.hidden && box.checked])) as Record<
      AttachmentKind,
      boolean
    >;
  return {
    root,
    included,
    paint() {
      const offers = kase.offers;
      const fixed = kase.firstPartOut();
      const want = included();
      for (const entry of entries) {
        const { kind } = entry;
        let bytes: number | null = null;
        let note = '';
        let locked = false;
        if (kind === 'commands') {
          bytes = kase.commands?.bytes ?? null;
          if (fixed) {
            // The first part carries them, or no later part can.
            if (!kase.carriedCommands()) bytes = null;
            locked = true;
            if (kase.delivery === 'sent') note = copy.included;
          } else if (kase.commands !== null && !kase.commands.slice.whole) note = copy.shortened;
        } else if (kind === 'settings') {
          bytes = offers?.settings.bytes ?? null;
        } else if (kind === 'screenshot') {
          bytes = offers?.screenshot?.bytes ?? null;
        } else {
          bytes = offers?.save?.bytes ?? null;
          note = copy.large;
        }
        if (bytes !== null && entry.row.hidden) entry.box.checked = defaults(kind);
        entry.row.hidden = bytes === null;
        if (bytes === null) continue;
        entry.size.textContent = formatSize(bytes);
        if (locked) entry.box.checked = true;
        const heavy = kind === 'screenshot' || kind === 'save';
        const over = heavy && !entry.box.checked && !kase.fitsAddendum({ ...want, [kind]: true });
        entry.box.disabled = locked || over || kase.submitted;
        entry.note.textContent = over ? copy.overCap : note;
      }
    },
  };
}
