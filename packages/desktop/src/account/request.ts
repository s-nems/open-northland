import type { DesktopServerRequest } from '@open-northland/platform/desktop-account';

const METHODS: readonly DesktopServerRequest['method'][] = ['GET', 'POST', 'DELETE'];
/** Only the parts of the server that know who asks. */
const PATH = /^\/v1\/(?:auth|ranked)(?:\/[\w-]+)+(?:\?[\w.*~%&=+-]*)?$/;
const MAX_PATH = 2048;
/** What the server reads at most of one request. */
const MAX_BODY = 16 * 1024;

/** A request as the page may ask for it, or null: the page is not trusted with the token that goes along. */
export function parseServerRequest(raw: unknown): DesktopServerRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { method: name, path, body } = raw as Record<string, unknown>;
  const method = METHODS.find((known) => known === name);
  if (method === undefined || typeof path !== 'string' || path.length > MAX_PATH || !PATH.test(path)) {
    return null;
  }
  if (body === undefined) return { method, path };
  if (typeof body !== 'object' || body === null || JSON.stringify(body).length > MAX_BODY) return null;
  return { method, path, body };
}
