import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { setMapPermission } from '../../../../../src/components/index.js';
import type { Command } from '../../../../../src/core/commands/index.js';
import type { BuildOrderEntry } from '../../../../../src/systems/computer-player/index.js';
import { buildOrderModule } from '../../../../../src/systems/computer-player/index.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { placedType } from '../../../../fixtures/buildings.js';
import { aiSim, BAKERY_TOP_TYPE, BAKERY_TYPE, ctxOf, oneLine, placeHq, SEAT, VIKING } from '../../support.js';

function placedTier(
  steps: readonly BuildOrderEntry[],
  ban?: number,
  content: ContentSet = aiContent(),
): number | undefined {
  const sim = aiSim(1, content);
  placeHq(sim);
  sim.step();
  if (ban !== undefined)
    setMapPermission(sim.world, { player: SEAT, tribe: VIKING, kind: 'house', typeId: ban, allowed: false });
  const commands: readonly Command[] = buildOrderModule(oneLine(steps)).run(
    sim.world,
    { ...ctxOf(sim), content },
    SEAT,
  );
  const placed = commands.find((c) => c.kind === 'placeBuilding');
  return placed?.kind === 'placeBuilding' ? placedType(content, placed) : undefined;
}

describe('a placement raises the highest tier the seat may', () => {
  const bakery: BuildOrderEntry = { kind: 'place', building: 'work_bakery_00', count: 1 };

  it('places the enabled upper tier outright, the lower one while the upper is locked', () => {
    expect(placedTier([bakery])).toBe(BAKERY_TOP_TYPE);
    expect(placedTier([bakery], BAKERY_TOP_TYPE)).toBe(BAKERY_TYPE);
  });
});
