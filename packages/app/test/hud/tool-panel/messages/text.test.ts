import { en } from '@open-northland/i18n/en';
import { pl } from '@open-northland/i18n/pl';
import { describe, expect, it } from 'vitest';
import { idleNoteType } from '../../../../src/hud/tool-panel/messages/idle-reasons.js';
import {
  composeMessageText,
  type MessageText,
  type MessageTextParts,
  type NoticeCopy,
  userMessageTypeName,
} from '../../../../src/hud/tool-panel/messages/text.js';
import {
  type IdleReasonKind,
  USER_MESSAGE_TYPE,
  type UserMessageTypeName,
} from '../../../../src/hud/tool-panel/messages/types.js';

/** The most characters a card line's own words may take, placeholders left out: a proxy for the stacked
 *  column's one 93 px line at 1080p, where 14 Polish characters measured 92 px and 16 English ones 84. */
const SHORT_LINE_MAX_CHARS = 16;
const PLACEHOLDER = /\{[A-Za-z]+\}/g;

const COPIES: readonly (readonly [string, NoticeCopy])[] = [
  ['pl', pl.userMessages],
  ['en', en.userMessages],
];

const BARE: MessageTextParts = { subjectName: 'Bjorn', jobLabel: null, goodName: null, stanceName: null };

/** Every part a type can name, so no placeholder is left for want of a value. */
function partsFor(name: UserMessageTypeName, female: boolean): MessageTextParts {
  return {
    ...BARE,
    jobLabel: female ? null : 'Rolnik',
    female,
    goodName: 'Chleb',
    stanceName: 'wrogi',
    detail: 'Prolongata',
    settings: ['Skala renderowania', 'Język'],
    minutesLeft: 5,
    technologySections: { jobs: ['Młynarz'], goods: [], houses: [], vehicles: [] },
    training: { course: 'school', profession: 'Młynarz' },
    stall: 'noInputSource',
    refusal: { reason: 'experience', building: 'Młyn', profession: 'Młynarz' },
    sharing: { change: 'openedToYou', building: 'Magazyn' },
    ...(name === 'familyBlocked'
      ? { family: { wait: 'livesApart', partner: { name: 'Olaf', jobLabel: 'Zwiadowca', female: false } } }
      : {}),
    fight: { buildings: 1, walls: 0, settlers: 0, vehicles: 0, enemies: ['Gracz 2'], wild: false },
  };
}

function compose(copy: NoticeCopy, name: UserMessageTypeName, parts: MessageTextParts): MessageText {
  return composeMessageText(USER_MESSAGE_TYPE[name], parts, copy);
}

/** Every card line a catalog holds, per key: one per type, plus the variants and the family waits. */
function shortLines(copy: NoticeCopy): Map<string, Set<string>> {
  const lines = new Map<string, Set<string>>();
  for (const [key, line] of Object.entries(copy.short)) {
    lines.set(key, new Set(typeof line === 'string' ? [line] : [line.he, line.she]));
  }
  for (const [wait, line] of Object.entries(copy.familyBlocked.short))
    lines.set(`family:${wait}`, new Set([line]));
  for (const [reason, line] of Object.entries(copy.productionStalled.short))
    lines.set(`stall:${reason}`, new Set([line]));
  for (const [reason, line] of Object.entries(copy.workerRefused.short))
    lines.set(`refusal:${reason}`, new Set([line]));
  for (const [change, line] of Object.entries(copy.storeSharing.short))
    lines.set(`sharing:${change}`, new Set([line]));
  return lines;
}

describe('notice text', () => {
  it.each(COPIES)(
    'words every type in %s from the catalog alone, every placeholder filled',
    (_lang, copy) => {
      for (const name of Object.keys(USER_MESSAGE_TYPE) as UserMessageTypeName[]) {
        for (const female of [false, true]) {
          const text = compose(copy, name, partsFor(name, female));
          for (const line of [text.short, text.full]) {
            expect(line, name).not.toMatch(PLACEHOLDER);
            expect(line, name).not.toMatch(/[—–]| {2}/);
            expect(line.trim(), name).not.toBe('');
          }
          // An idle reason and the experience lists follow the full text as sentences of their own.
          expect(text.full.split('\n')[0], name).toMatch(/\.$/);
        }
      }
    },
  );

  it.each(COPIES)('gives every type in %s its own card line, short enough for one line', (_lang, copy) => {
    const owner = new Map<string, string>();
    for (const [key, lines] of shortLines(copy)) {
      for (const line of lines) {
        expect(owner.get(line), `"${line}" on ${key}`).toBeUndefined();
        owner.set(line, key);
        expect(line.replace(PLACEHOLDER, '').trim().length, line).toBeLessThanOrEqual(SHORT_LINE_MAX_CHARS);
      }
    }
  });

  it.each(COPIES)('words every idle reason in %s, and a worker the sim gives none', (_lang, copy) => {
    const kinds = Object.keys(copy.idleReason.short) as IdleReasonKind[];
    expect(new Set(kinds)).toEqual(new Set(Object.keys(copy.idleReason.full)));
    expect(new Set(kinds)).toEqual(new Set(Object.keys(copy.idleReason.withoutGood)));
    expect(new Set(Object.values(copy.idleReason.short)).size).toBe(kinds.length);
    const cases = [...kinds.map((kind) => ({ kind, goodTypes: [4] })), null].flatMap((idle) =>
      ['Chleb', null].map((goodName) => ({ idle, goodName })),
    );
    for (const { idle, goodName } of cases) {
      for (const female of [false, true]) {
        const name = userMessageTypeName(idleNoteType(idle));
        const text = compose(copy, name, { ...BARE, female, goodName, idle });
        for (const line of [text.short, text.full]) {
          expect(line, idle?.kind).not.toMatch(PLACEHOLDER);
          expect(line, idle?.kind).not.toMatch(/[—–]| {2}|: ?[.,]|:$/);
        }
        expect(text.short.replace('Chleb', '').trim().length, text.short).toBeLessThanOrEqual(
          SHORT_LINE_MAX_CHARS,
        );
        expect(text.full).toMatch(/\.$/);
      }
    }
  });
});
