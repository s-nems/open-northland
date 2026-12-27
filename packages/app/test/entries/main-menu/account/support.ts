import { type KnownAccount, PlayerAccount } from '@open-northland/client-shell/api/account';
import { ApiClient } from '@open-northland/client-shell/api/client';
import type { OutsideDoor } from '@open-northland/client-shell/api/outside';
import type { Account } from '@open-northland/data';
import type { ApiReply, ApiRequest } from '@open-northland/platform/api-request';

export const OGAR: Account = {
  id: '0123456789abcdef',
  name: 'Ogar',
  createdAt: '2026-01-01T00:00:00.000Z',
  email: 'o***@mail.example',
  nextEmail: null,
  logins: ['password'],
};
export const CODE = '123456';

type Body = Readonly<Record<string, unknown>>;
type Answers = Readonly<Record<string, (body: Body) => ApiReply | Promise<ApiReply>>>;

export const ok = (body?: unknown): ApiReply => ({ status: 200, ...(body === undefined ? {} : { body }) });
export const refuse = (error: string, more: Body = {}): ApiReply => ({
  status: 400,
  body: { error, ...more },
});

/** A player over a server that answers `answers` by path; by default nobody is signed in and it offers
 *  passwords and mail only. */
export function playerOver(
  answers: Answers,
  door: OutsideDoor | null = null,
  last: KnownAccount | null = null,
) {
  const asked: ApiRequest[] = [];
  const known: Answers = {
    '/v1/auth/me': () => refuse('signedOut'),
    '/v1/auth/features': () => ok({ accounts: true, google: false, discord: false, email: true, terms: 1 }),
    '/v1/auth/sessions': () => ok({ sessions: [] }),
    ...answers,
  };
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    asked.push(request);
    const answer = known[request.path];
    if (answer === undefined) throw new Error(`nothing answers ${request.path}`);
    return answer(Object(request.body));
  };
  const client = new ApiClient({ send, read: send, transport: async () => 'cookie' });
  const remembered = { read: () => last, write: () => undefined };
  const awaited = { read: () => null, write: () => undefined };
  const account = new PlayerAccount({ client, remembered, awaited, outside: async () => door });
  const sent = (path: string): unknown[] => asked.filter((one) => one.path === path).map(({ body }) => body);
  return { account, client, asked, sent };
}

/** The steps of the account on the page, in a window or in a panel, by what a player sees of them. */
export const screen = {
  dialog: () => document.querySelector<HTMLElement>('.account-window'),
  title: () => screen.dialog()?.querySelector('h2')?.textContent,
  text: () => screen.dialog()?.textContent ?? '',
  button(label: string): HTMLButtonElement {
    const buttons = [...(screen.dialog()?.querySelectorAll('button') ?? [])];
    const found = buttons.find((one) => (one.getAttribute('aria-label') ?? one.textContent) === label);
    if (found === undefined) throw new Error(`no button ${label} in: ${screen.text()}`);
    return found;
  },
  /** Fills the fields in their order and sends the form. */
  send(...values: readonly string[]): void {
    const inputs = [...(screen.dialog()?.querySelectorAll<HTMLInputElement>('input:not([readonly])') ?? [])];
    for (const [index, value] of values.entries()) {
      const input = inputs[index];
      if (input === undefined) throw new Error(`no field ${index} in: ${screen.text()}`);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    screen.dialog()?.querySelector('form')?.requestSubmit();
  },
  escape(): void {
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    screen.dialog()?.dispatchEvent(key);
  },
};
