# Resolve blank initial views in imported campaigns

**Area:** app, sim, render · **Priority:** P2

A catalogue audit recorded seven imported maps completing loading and advancing at least 360
simulation ticks while retaining a blank initial view, without a JavaScript error. Reproduction cases:

- Shadow of Imperial Glory: main map and Shadow of Imperial GlorySub1.
- Stealing the Heart: sub1, sub2 and Sub3.
- Battle for Antiochia: folder Battle for Antiohia.
- MZ1-Okup-Zejtar.

The audit used seed 7 and the first visible claimable seat (otherwise player 0). Several cases had
no player-0-owned entities and capitalized mission fields, which conversion now reads. A single
shared cause is not established; the starts have not been rechecked against the current map/campaign
boot paths.

## Scope

- Retest on current code. Trace initial camera, fog/visibility, seat selection, scripted spawning and
  campaign transfer state.
- Distinguish supported standalone starts from submaps that require a campaign predecessor;
  reproduce the latter through a valid transition before classifying an engine failure.
- Fix confirmed startup defects. Where standalone entry is invalid, make the supported entry path
  explicit in map selection instead of presenting an unexplained empty game.
- Avoid duplicate mission fixes owned by linked tickets; this ticket owns the observable outcome.

## Verify

Each of the seven cases has either a demonstrated playable supported start or a clear explanation
and UI treatment of its campaign prerequisite. Check screenshots and owned/visible state after
closing any mission book, not only loader disappearance or tick advancement. Include an automatic
submap transition in focused regression coverage.
