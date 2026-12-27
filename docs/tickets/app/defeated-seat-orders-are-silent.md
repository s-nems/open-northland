# Show a defeated seat's unit commands as unavailable

**Area:** app · **Focus:** `packages/app/src/view/unit-controls`, `packages/app/src/hud/dom` · **Priority:** P3

While the sim refuses a seat's orders (`SessionHost.seatOrdersRefused`, or a spectator's watch), the
construction entry reads unavailable, placements refuse to start and every order the HUD sends plays
the fail cue; a defeated seat that is not watching also gets a standing line saying why. The action
ring and the command controls of the settler, group, building and vehicle panels still look active: a
defeated player only learns from the cue and the line that a press does nothing.

## Scope

- In that state the order controls of the unit and building panels and the action ring read as
  unavailable, from the one refusal state the game view reads per frame; the panels' information
  stays readable.

## Verify

- Headless: a panel built while refused shows its order controls disabled.
- Browser, two players on a local relay: one surrenders, selects a settler and a building, and sees
  their order controls unavailable at 0.75 and 1.25 UI scale.
