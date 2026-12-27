import { apiStoppedAnswering, fastestApi } from '@open-northland/platform/api-address';
import type { ApiReply, ApiRequest } from '@open-northland/platform/api-request';
import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import type { ApiLink } from './client.js';

/** The shell's answer from the server at `base`, or an error for none. */
export function answered(base: string, reply: ApiReply | null): ApiReply {
  if (reply !== null) return reply;
  apiStoppedAnswering(base);
  throw new Error('the server did not answer the desktop shell');
}

/** Through the desktop shell, which holds the session's token. */
export function desktopLink(shell: DesktopAccount): ApiLink {
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    const base = await fastestApi();
    return answered(base, await shell.request(base, request));
  };
  return { transport: async () => 'token', send, read: send };
}
