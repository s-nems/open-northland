import { JOB_BUILDER, JOB_CIVILIST, JOB_POTTER } from '@open-northland/content/catalog/jobs';
import { type PickerEntry, pickerEntries } from '@open-northland/content/catalog/professions';
import { describe, expect, it } from 'vitest';
import { professionChoices } from '../../../src/hud/dom/profession-choices.js';

const ENTRIES: readonly PickerEntry[] = [
  { kind: 'header', label: 'Basic' },
  { kind: 'profession', jobType: 0, label: 'Idle' },
  { kind: 'header', label: 'Special' },
  { kind: 'header', label: 'Production' },
  { kind: 'profession', jobType: 2, label: 'Joiner' },
  { kind: 'profession', jobType: 3, label: 'Mason' },
];

describe('professionChoices', () => {
  it('drops hidden professions and groups with no visible jobs', () => {
    const groups = professionChoices(
      ENTRIES,
      (job) => job === 2,
      () => false,
      () => 'Needs experience',
    );
    expect(groups).toEqual([
      {
        label: 'Production',
        rows: [{ key: '2', label: 'Joiner', reason: 'Needs experience' }],
      },
    ]);
  });

  it('leads each trade with its products, and non-producing trades with none', () => {
    const rows = professionChoices(
      pickerEntries(),
      () => true,
      () => true,
    ).flatMap((group) => group.rows);
    expect(rows.find((row) => row.key === String(JOB_POTTER))?.goodIds).toEqual([
      'brick',
      'tile',
      'crockery',
    ]);
    expect(rows.find((row) => row.key === String(JOB_BUILDER))?.goodIds).toBeUndefined();
    const civilian = rows.find((row) => row.key === String(JOB_CIVILIST));
    expect(civilian).toBeDefined();
    expect(civilian?.goodIds).toBeUndefined();
  });
});
