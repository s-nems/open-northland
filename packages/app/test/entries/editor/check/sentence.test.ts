import type { Finding, ProblemRow } from '@open-northland/editor/check';
import { expect, it } from 'vitest';
import { rowSentence } from '../../../../src/entries/editor/check/sentence.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { setActiveLocale } from '../../../../src/i18n/index.js';

const SEATS = { number: (seat: number) => seat, name: () => undefined, editor: false } as const;

it('names the kind of an emptied field, and counts the fields and the rules that hold them apart', async () => {
  setActiveLocale('pol');
  const words = await loadEditorMessages('pol');
  const message = { key: 'check.problems.blocks.emptyField', params: { field: 'player' } };
  const empty = (rule: `r${number}`): Finding => ({
    check: 'references.emptyField',
    subject: { subMap: null, thing: { kind: 'id', id: rule } },
    message,
    fix: null,
    stage: 'rules',
  });
  const row: ProblemRow = {
    section: 'blocks',
    check: 'references.emptyField',
    stage: 'rules',
    message,
    findings: [empty('r1'), empty('r1'), empty('r1'), empty('r2'), empty('r2')],
    blocksPlay: true,
  };
  expect(rowSentence(words, row, SEATS)).toBe(
    'W regułach jest 5 pustych pól „gracz” (reguł z takimi polami: 2). Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
  );
});
