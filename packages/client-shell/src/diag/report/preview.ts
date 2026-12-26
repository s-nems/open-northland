import type { ReportUpload } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { formatSize } from './attachment-list.js';
import { element } from './element.js';
import { reportUrl } from './send.js';

/** The preview shows this many commands of a long log and counts the rest. */
const PREVIEW_COMMANDS = 20;
/** A preview longer than this is cut; the download holds everything. */
const PREVIEW_MAX_CHARS = 300_000;
const PREVIEW_DEBOUNCE_MS = 300;

/** Base64 bytes and long command logs shown by size, so the preview stays readable. */
function previewReplacer(_key: string, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = { ...record };
  if (typeof record.data === 'string' && ('type' in record || 'name' in record)) {
    out.data = `[${formatSize((record.data.length * 3) / 4)} of base64 data, not shown]`;
  }
  if (Array.isArray(record.commands) && record.commands.length > PREVIEW_COMMANDS) {
    out.commands = [
      ...record.commands.slice(0, PREVIEW_COMMANDS),
      `[${record.commands.length - PREVIEW_COMMANDS} more commands, not shown]`,
    ];
  }
  return out;
}

function previewText(uploads: readonly ReportUpload[], api: string): string {
  const text = uploads
    .map(
      (upload) =>
        `POST ${reportUrl(api, upload.part, upload.id)}\n${JSON.stringify(upload, previewReplacer, 2)}`,
    )
    .join('\n\n');
  return text.length <= PREVIEW_MAX_CHARS ? text : `${text.slice(0, PREVIEW_MAX_CHARS)}\n…`;
}

export interface PreviewedUploads {
  /** What went out, once the player pressed Send; null before. */
  readonly sent: () => readonly ReportUpload[] | null;
  /** What Send would post now. */
  readonly pending: () => Promise<readonly ReportUpload[]>;
}

export interface ReportPreview {
  readonly root: HTMLDetailsElement;
  /** Something that shapes the uploads changed; an open preview follows it. */
  refresh(): void;
  dispose(): void;
}

/** The pane a player opens to read what the report sends. */
export function reportPreview(uploads: PreviewedUploads, api: string): ReportPreview {
  const root = element('details', 'on-report__preview');
  const json = element('pre', 'on-report__json');
  root.append(element('summary', 'on-report__summary', messages().bugReport.preview), json);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const refresh = (): void => {
    if (!root.open) return;
    cancel();
    const sent = uploads.sent();
    if (sent !== null) {
      json.textContent = previewText(sent, api);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void uploads.pending().then(
        (pending) => {
          json.textContent = previewText(pending, api);
        },
        (error: unknown) => diag.warn('report', 'preview failed', error),
      );
    }, PREVIEW_DEBOUNCE_MS);
  };
  root.addEventListener('toggle', refresh);
  return { root, refresh, dispose: cancel };
}
