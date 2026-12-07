# Make Stealing the Heart start, and recheck MZ1-Okup-Zejtar

**Area:** data, sim, app · **Priority:** P2

A catalogue audit recorded imported maps that loaded into a blank or ended start. Shadow of Imperial
Glory and Battle for Antiochia now start and reach their sub-maps through `StartSubMission`; their
sub-maps are listed in no menu, as the original reaches them only through their parent. Two cases
remain:

- **Stealing the Heart** (catalogue `cn-hxo45yyc7o7qsijs21rckbk2`) shows Defeat on its first
  mission pass. Its hero Takakun is `sethuman 19 ... 100` in `staticobjects.inc`, and mission 47
  (`HumansDied 100`) fails the map once group 100 is gone. The map format holds seats 0..15
  (`MAP_PLAYER_SLOTS`), so the import drops the hero (`unitOfNoSeat`) and 26 script lines naming
  players 16..23 (`playerNotASeat`). Its sub-maps 1–3 are reached only after this start.
- **MZ1-Okup-Zejtar**: the catalogue API answers `{"error":"no file"}` for its file, so it cannot be
  reproduced.

## Scope

- Establish from the owned copy how many players the original holds and how it treats a player past
  the seats a lobby offers (an object owner only, or a full player with diplomacy and AI). Decide
  whether the format and sim widen their seat range or the import maps such owners onto a held seat;
  record the source basis.
- Recheck MZ1-Okup-Zejtar once its file is available.

## Verify

Stealing the Heart starts without Defeat, and its first `StartSubMission` reaches sub-map 1 in the
browser, checked by screenshot and owned state after closing the mission book. Converted pack maps
stay unchanged unless the decision changes them on purpose.
