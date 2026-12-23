import { describe, expect, it } from 'vitest';
import {
  ACTION_COMMANDS,
  type ActionArm,
  type ActionCommand,
  type ActionCommandId,
  type ActionGroup,
  type ActionRingLayout,
  actionRingMenu,
  BOTTOM_ARM,
  hitTestActionRing,
  layoutActionRing,
  type PlacedActionCommand,
  RIGHT_ARM,
  TOP_ARM,
} from '../../../src/hud/action-ring/index.js';

const centre = (p: PlacedActionCommand): { x: number; y: number } => ({
  x: p.rect.x + p.rect.w / 2,
  y: p.rect.y + p.rect.h / 2,
});
function command(id: ActionCommandId): ActionCommand {
  const found = ACTION_COMMANDS.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no command ${id}`);
  return found;
}
/** A group of any three commands on `arm`; the geometry does not care which orders they are. */
const trio = (
  arm: ActionArm,
  ids: readonly [ActionCommandId, ActionCommandId, ActionCommandId],
): ActionGroup => ({
  arm,
  commands: ids.map(command),
});
const BOTTOM_TRIO = ['haveGirl', 'haveBoy', 'marry'] as const;
const TOP_TRIO = ['changeProfession', 'assignWorkArea', 'erectSignpost'] as const;
function placed(l: ActionRingLayout, id: ActionCommandId): PlacedActionCommand {
  const p = l.buttons.find((b) => b.command.id === id);
  if (p === undefined) throw new Error(`no button for ${id}`);
  return p;
}
const xOf = (l: ActionRingLayout, id: ActionCommandId): number => centre(placed(l, id)).x;
const yOf = (l: ActionRingLayout, id: ActionCommandId): number => centre(placed(l, id)).y;

describe('action-ring-layout - arm footprint', () => {
  it('clamps the whole menu on-screen when it would spill past an edge', () => {
    // Settler near the top edge: the top arm would place buttons at negative y.
    const l = layoutActionRing(
      [trio(BOTTOM_ARM, BOTTOM_TRIO), trio(TOP_ARM, TOP_TRIO)],
      500,
      40,
      1,
      1000,
      800,
    );
    for (const p of l.buttons) expect(p.rect.y).toBeGreaterThanOrEqual(0);
    // The whole menu shifted as a rigid body - relative spacing is preserved.
    const free = layoutActionRing(
      [trio(BOTTOM_ARM, BOTTOM_TRIO), trio(TOP_ARM, TOP_TRIO)],
      500,
      400,
      1,
      1000,
      800,
    );
    expect(xOf(l, 'haveBoy') - xOf(l, 'haveGirl')).toBe(xOf(free, 'haveBoy') - xOf(free, 'haveGirl'));
    expect(yOf(l, 'haveGirl') - yOf(l, 'changeProfession')).toBe(
      yOf(free, 'haveGirl') - yOf(free, 'changeProfession'),
    );
  });

  it('keeps right of a window edge when the band fits the menu, and on-screen when it does not', () => {
    const arms = [trio(BOTTOM_ARM, BOTTOM_TRIO), trio(TOP_ARM, TOP_TRIO), trio(RIGHT_ARM, TOP_TRIO)];
    const edge = 700;
    const kept = layoutActionRing(arms, 720, 400, 1, 1000, 800, edge);
    expect(kept.bounds.x).toBe(edge);
    expect(kept.bounds.x + kept.bounds.w).toBeLessThanOrEqual(1000);
    // A band narrower than the menu leaves it where the screen alone puts it.
    const tight = layoutActionRing(arms, 720, 400, 1, 1000, 800, 950);
    expect(tight).toEqual(layoutActionRing(arms, 720, 400, 1, 1000, 800));
  });
});

describe('action-ring-layout - hit-test (a click → the right order)', () => {
  const everything = actionRingMenu(new Set(ACTION_COMMANDS.map((c) => c.id)));

  it('returns the command under a click and null off the menu', () => {
    const l = layoutActionRing(everything, 500, 400, 1, 2000, 2000);
    const openP = l.buttons.find((p) => p.command.id === 'changeProfession');
    if (openP === undefined) throw new Error('missing change-profession button');
    expect(hitTestActionRing(l, centre(openP).x, centre(openP).y)?.id).toBe('changeProfession');
    // A button is hit-testable from its very corner pixel.
    const attackP = l.buttons.find((p) => p.command.id === 'attackPosition');
    if (attackP === undefined) throw new Error('missing attack-position button');
    expect(hitTestActionRing(l, attackP.rect.x + 1, attackP.rect.y + 1)?.id).toBe('attackPosition');
    // Dead centre (over the settler, between the arms) hits nothing.
    expect(hitTestActionRing(l, 500, 400)).toBeNull();
    // An empty menu has no hittable button.
    expect(hitTestActionRing(layoutActionRing([], 500, 400, 1, 2000, 2000), 500, 400)).toBeNull();
  });
});
