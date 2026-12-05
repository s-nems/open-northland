# Arm every wearer of a weapon good, not only the soldier band

**Area:** sim · **Priority:** P3

## Problem

`armedWith` (`systems/conflict/weapons.ts`) takes the row of the good in a person's weapon slot only when
that row binds the job he is played as, which only a soldier's class does. A civilian, scout or hero that
equips a weapon good therefore fights with his own job's row (fists, a hero's own weapon), while
`walkStepModifiersOf` (`systems/movement/walk-cost.ts`) weighs the good's first row, so the same wearer is
encumbered by a weapon he cannot swing.

In the original, equipping a weapon sets the human's weapon type unconditionally and only
*additionally* flips its job when the human is inside the soldier bands (jobs 31-41 or 42-47).
Walk speed and combat both read that one weapon type.

## Scope

Let the derivation take the held good's row for any wearer whose good resolves to a `[weapontype]` row of
its tribe, keeping the class flip and the assistant booking inside the soldier band, and let
`equipmentWeight` read that same resolution. Check a hero's fixed arms (his good is a soldier's row too),
`unwieldWeapon` and a display-only weapon good with no class row.

## Verify

Unit cover: civilian/scout equip and unequip, a soldier class flip, a hero, and a display-only good.
Assert the same weapon row backs both `armedWith` and `walkStepModifiersOf().equipmentWeight`.
Re-run the state-hash goldens; a changed golden names the behavior change in its commit.
