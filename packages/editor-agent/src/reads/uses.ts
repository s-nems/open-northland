import type { ScriptIndex } from '@open-northland/editor/rules';
import type { TextUse } from '@open-northland/editor/texts';

/** How many users a row names; the rest are counted. An agent design value. */
export const MAX_NAMED_USERS = 8;

/** What names a thing: a rule (its lines or its objective), a seat's plan, a seat's name, a group's
 *  name, a module or a briefing page. */
export type User =
  | { readonly kind: 'rule' | 'group' | 'page'; readonly id: string }
  | { readonly kind: 'plan' | 'seat'; readonly seat: number }
  | { readonly kind: 'module' };

const userKey = (user: User): string =>
  'id' in user ? user.id : 'seat' in user ? `${user.kind}${user.seat}` : user.kind;

function unique(users: readonly User[]): readonly User[] {
  const seen = new Map<string, User>();
  for (const user of users) if (!seen.has(userKey(user))) seen.set(userKey(user), user);
  return [...seen.values()];
}

/** The rules and seat plans that name `id`, each once, rules in run order. */
export function scriptUsers(index: ScriptIndex, id: string): readonly User[] {
  return unique(
    index
      .usesOf(id)
      .map(
        (use): User =>
          use.where === 'computer' ? { kind: 'plan', seat: use.seat } : { kind: 'rule', id: use.rule },
      ),
  );
}

function textUser(use: TextUse): User {
  switch (use.kind) {
    case 'seatName':
    case 'seatShortName':
      return { kind: 'seat', seat: use.seat };
    case 'objective':
    case 'line':
      return { kind: 'rule', id: use.rule };
    case 'groupName':
      return { kind: 'group', id: use.group };
    case 'module':
      return { kind: 'module' };
    case 'page':
      return { kind: 'page', id: use.page };
  }
}

/** What names a text, each once, in the order the documents hold them. */
export const textUsers = (uses: readonly TextUse[]): readonly User[] => unique(uses.map(textUser));

function userText(user: User, qualified: (id: string) => string): string {
  switch (user.kind) {
    case 'rule':
      return qualified(user.id);
    case 'group':
      return `group ${qualified(user.id)} name`;
    case 'page':
      return `page ${qualified(user.id)}`;
    case 'plan':
      return `seat ${user.seat} plan`;
    case 'seat':
      return `seat ${user.seat} name`;
    case 'module':
      return 'a module';
  }
}

/** `used by r3, r12, seat 1 plan and 4 more`, or `used by nothing`. */
export function usedByText(users: readonly User[], qualified: (id: string) => string): string {
  if (users.length === 0) return 'used by nothing';
  const named = users.slice(0, MAX_NAMED_USERS).map((user) => userText(user, qualified));
  const rest = users.length - named.length;
  return `used by ${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}
