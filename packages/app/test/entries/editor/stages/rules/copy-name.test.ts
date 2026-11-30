import { describe, expect, it } from 'vitest';
import { copyName } from '../../../../../src/entries/editor/stages/rules/copy-name.js';

describe("a rule copy's name", () => {
  it('numbers the copies of a rule after the rule, a copy of a copy among them', () => {
    const name = copyName({ copyName: '{name} (kopia)', copyNumbered: '{name} (kopia {number})' });
    expect(name('Fala', new Set())).toBe('Fala (kopia)');
    expect(name('Fala', new Set(['Fala (kopia)']))).toBe('Fala (kopia 2)');
    expect(name('Fala (kopia)', new Set(['Fala (kopia)', 'Fala (kopia 2)']))).toBe('Fala (kopia 3)');
    expect(name('Fala (kopia 3)', new Set(['Fala (kopia)']))).toBe('Fala (kopia 2)');
  });

  it('reads the templates of a language that writes the copy word without a space', () => {
    const name = copyName({ copyName: '{name}（副本）', copyNumbered: '{name}（副本 {number}）' });
    expect(name('波（副本）', new Set(['波（副本）']))).toBe('波（副本 2）');
  });
});
