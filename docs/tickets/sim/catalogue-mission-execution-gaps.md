# Resolve remaining catalogue mission execution failures

**Area:** sim, app · **Priority:** P2

Catalogue-start warnings reported failed `SetLandscape` and `SetHouse` actions; these require
reproduction and do not alone prove an implementation defect. Entry points are
`packages/sim/src/systems/missions/` and `packages/app/src/view/script/presentation.ts`.

## Scope

- Reproduce `SetLandscape` failures in Piaski Niezgody, PDP 03, Kraina lawy and Wilczy Ląd, and
  `SetHouse` in DOLINA PEŁNA NIESPODZIANEK. Separate unavailable types, invalid targets, legitimate
  placement refusal and execution defects; report the actual reason and fix confirmed defects.
- Rerun the affected map starts to establish the remaining warnings. Do not weaken goal checks or
  fabricate placements to silence a warning. Keep unrelated result fidelity work in
  [the existing ticket](../features/mission-result-world-approximations.md).

## Verify

Cover confirmed failed-action reasons at the owning layer and rerun affected map starts. Existing
continent-goal regressions continue passing.
