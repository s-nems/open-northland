import type { Language, SubMapId } from '@open-northland/data';
import type { AssetUse } from '@open-northland/editor/assets';
import type { ScriptIndex } from '@open-northland/editor/rules';
import type { TextUse } from '@open-northland/editor/texts';
import type { ConvertedView, Page } from '@open-northland/map-format';

/** How many users a row names; the rest are counted. An agent design value. */
export const MAX_NAMED_USERS = 8;

/** What names a thing: a rule (its lines or its objective), a seat's plan, a seat's name, a group's
 *  name, a counter's option, a button, a question or a briefing page; a file also the map's picture, the music
 *  of the main map (`subMap` null) or a sub-map, and a film as its poster (`language` null) or its subtitles in a
 *  language. */
export type User =
  | {
      readonly kind: 'rule' | 'group' | 'place' | 'page' | 'counter' | 'button' | 'question';
      readonly id: string;
    }
  | { readonly kind: 'plan' | 'seat'; readonly seat: number }
  | { readonly kind: 'mapPicture' }
  | { readonly kind: 'itemIcon'; readonly item: string }
  | { readonly kind: 'itemGround'; readonly item: string }
  | { readonly kind: 'peopleIcon'; readonly people: string }
  | { readonly kind: 'peopleGraphic'; readonly people: string }
  | { readonly kind: 'buildingGraphic'; readonly people: string }
  | { readonly kind: 'music'; readonly subMap: string | null }
  | { readonly kind: 'film'; readonly film: string; readonly language: Language | null };

function userKey(user: User): string {
  switch (user.kind) {
    case 'rule':
    case 'group':
    case 'place':
    case 'page':
    case 'counter':
    case 'button':
    case 'question':
      return user.id;
    case 'plan':
    case 'seat':
      return `${user.kind}${user.seat}`;
    case 'mapPicture':
      return user.kind;
    case 'itemIcon':
    case 'itemGround':
      return `${user.kind}${user.item}`;
    case 'peopleIcon':
    case 'peopleGraphic':
    case 'buildingGraphic':
      return `${user.kind}${user.people}`;
    case 'music':
      return `${user.kind}${user.subMap ?? ''}`;
    case 'film':
      return `${user.kind}${user.film}${user.language ?? ''}`;
  }
}

function unique(users: readonly User[]): readonly User[] {
  const seen = new Map<string, User>();
  for (const user of users) if (!seen.has(userKey(user))) seen.set(userKey(user), user);
  return [...seen.values()];
}

/** The rules and seat plans that name `id`, each once, rules in run order. */
export function scriptUsers(index: ScriptIndex, id: string): readonly User[] {
  return unique(
    index.usesOf(id).map((use): User => {
      if (use.where === 'computer') return { kind: 'plan', seat: use.seat };
      return 'rule' in use ? { kind: 'rule', id: use.rule } : { kind: 'place', id: use.place };
    }),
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
    case 'option':
      return { kind: 'counter', id: use.counter };
    case 'button':
      return { kind: 'button', id: use.button };
    case 'question':
      return { kind: 'question', id: use.question };
    case 'page':
      return { kind: 'page', id: use.page };
  }
}

type ScopedId = (scope: SubMapId | null, id: string) => string;

function fileUser(use: AssetUse, qualified: ScopedId): User {
  switch (use.kind) {
    case 'mapPicture':
    case 'itemIcon':
    case 'itemGround':
    case 'peopleIcon':
    case 'peopleGraphic':
    case 'buildingGraphic':
    case 'music':
    case 'film':
      return use;
    case 'rule':
      return { kind: 'rule', id: qualified(use.subMap, use.rule) };
    case 'page':
      return { kind: 'page', id: qualified(use.subMap, use.page) };
    case 'question':
      return { kind: 'question', id: qualified(use.subMap, use.question) };
  }
}

/** What uses a file, each once, in the order the format reads them: a rule, a page or a question by its
 *  id in its own scope, as `qualified` prints it, since a file belongs to the whole map. */
export const fileUsers = (uses: readonly AssetUse[], qualified: ScopedId): readonly User[] =>
  unique(uses.map((use) => fileUser(use, qualified)));

/** What names a text, each once, in the order the documents hold them. */
export const textUsers = (uses: readonly TextUse[]): readonly User[] => unique(uses.map(textUser));

/** The groups `page` names: a view of a group's first person, and a move of the game's view to a group. */
function pageGroups(page: Page): ReadonlySet<string> {
  const groups = new Set<string>();
  const view = (shows: ConvertedView) => {
    if (shows.kind === 'person' || shows.kind === 'portrait') groups.add(shows.group);
  };
  if ('layout' in page) {
    for (const block of page.layout) if (block.kind === 'view') view(block.shows);
    return groups;
  }
  for (const blocks of Object.values(page.converted)) {
    for (const block of blocks ?? []) {
      if (block.kind === 'lookAtGroup') groups.add(block.group);
      if (block.kind === 'views') for (const shown of block.views) view(shown);
    }
  }
  return groups;
}

/** The briefing pages naming each group, in page order: deleting the group changes them. */
export function groupPageUsers(pages: readonly Page[]): ReadonlyMap<string, readonly User[]> {
  const users = new Map<string, User[]>();
  for (const page of pages)
    for (const group of pageGroups(page))
      users.set(group, [...(users.get(group) ?? []), { kind: 'page', id: page.id }]);
  return users;
}

function userText(user: User, qualified: (id: string) => string): string {
  switch (user.kind) {
    case 'rule':
      return qualified(user.id);
    case 'group':
      return `group ${qualified(user.id)} name`;
    case 'counter':
      return `counter ${qualified(user.id)} option`;
    case 'button':
      return `button ${qualified(user.id)}`;
    case 'question':
      return `question ${qualified(user.id)}`;
    case 'page':
      return `page ${qualified(user.id)}`;
    case 'place':
      return `place ${qualified(user.id)}`;
    case 'plan':
      return `seat ${user.seat} plan`;
    case 'seat':
      return `seat ${user.seat} name`;
    case 'mapPicture':
      return 'the map picture';
    case 'itemIcon':
      return `the icon of item ${user.item}`;
    case 'itemGround':
      return `the ground graphic of item ${user.item}`;
    case 'peopleIcon':
      return `the icon of people ${user.people}`;
    case 'peopleGraphic':
      return `the settler graphic of people ${user.people}`;
    case 'buildingGraphic':
      return `the building graphic of people ${user.people}`;
    case 'music':
      return user.subMap === null ? "the map's music" : `sub-map ${user.subMap}'s music`;
    case 'film':
      return user.language === null
        ? `film ${user.film}'s poster`
        : `film ${user.film}'s ${user.language} subtitles`;
  }
}

/** `used by r3, r12, seat 1 plan and 4 more`, or `used by nothing`. */
export function usedByText(users: readonly User[], qualified: (id: string) => string): string {
  if (users.length === 0) return 'used by nothing';
  const named = users.slice(0, MAX_NAMED_USERS).map((user) => userText(user, qualified));
  const rest = users.length - named.length;
  return `used by ${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}
