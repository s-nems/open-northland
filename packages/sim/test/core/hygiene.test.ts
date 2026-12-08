import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { nondeterministicCalls } from '../fixtures/hygiene.js';

// Sim and lockstep production code, and the map format and ground lattice whose computed lanes the
// sim reads, must not depend on ambient nondeterminism.
const DETERMINISTIC_SRC = [
  fileURLToPath(new URL('../../src', import.meta.url)),
  fileURLToPath(new URL('../../../lockstep/src', import.meta.url)),
  fileURLToPath(new URL('../../../map-format/src', import.meta.url)),
  fileURLToPath(new URL('../../../data/src/ground-lattice.ts', import.meta.url)),
];

describe('determinism hygiene', () => {
  it('the deterministic packages contain no nondeterministic globals', () => {
    const violations = nondeterministicCalls(DETERMINISTIC_SRC);
    expect(violations, violations.join('\n')).toEqual([]);
  });
});
