# Decide whether a trade or a soldier staggers when hit

**Area:** sim · **Focus:** hit reaction · **Priority:** P2
**Needs user:** observe in the running original whether a working trade or a soldier flinches when struck.

Clips resolve through the job's `baseatomics` chain (`inheritedAtomicBinding`, `@open-northland/data`),
but the hit-reaction gate in `packages/sim/src/systems/settlers/atomics/effects/combat/hit/reaction.ts`
still reads the victim's own `setatomic` rows: `collectHitReaction` flinches only a victim whose own job
binds the `attacked` atomic (82), and `interruptible` judges the running atomic by the job's own binding.
The viking binds `attacked` on the woman and the civilian alone, so a civilian trade and every soldier
and hero, the usual targets, never flinch, though the chain reaches the civilian's clip for each of them.

## Scope

- Observe whether a working civilian trade (a woodcutter at a tree, a carrier with a load) and a soldier
  play the flinch when an enemy strikes them, and whether a non-interruptible work clip holds it.
- If it flinches, resolve both reads through the chain as `atomicClipName` does; otherwise name the
  own-binding rule as the original's in the gate's comment.

## Verify

A synthetic hit on a working trade with no `attacked` row of its own flinches or not as observed, and
the combat golden moves only if the rule changes.
