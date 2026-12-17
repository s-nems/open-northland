import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { nondeterministicCalls } from '../../sim/test/fixtures/hygiene.js';

// The modules that write simulation state before tick zero: the scenes' `build(sim)`, the content
// package's fallback catalog, the names and map texts a world's setup reads, and the world setup a
// playable entry runs. The rest of the app may read the clock and floats.
const WORLD_SETUP_SRC = [
  '../src/scenes',
  '../../content/src/catalog',
  '../../content/src/gui/localized-names.ts',
  '../../content/src/map/strings.ts',
  '../../content/src/map/tutorial.ts',
  '../../world/src/game',
  '../../world/src/session/worker/map-world-boot.ts',
].map((path) => fileURLToPath(new URL(path, import.meta.url)));

/** A new match's seed is drawn once outside the sim and carried in the session, so its world replays. */
const SEED_DRAW = /[/\\]game[/\\]match[/\\]session-url\.ts:\d+ .*drawSessionSeed.*Math\.random/;

it('the app world setup contains no nondeterministic globals', () => {
  const violations = nondeterministicCalls(WORLD_SETUP_SRC).filter((line) => !SEED_DRAW.test(line));
  expect(violations, violations.join('\n')).toEqual([]);
});
