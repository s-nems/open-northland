# World package contract

Builds and runs a playable world without a page, for the game, the relay worker and the editor's
preview. No DOM, page or route here, because the sim and relay workers load it.

- Build a world from the session descriptor alone, never from the local seat, language or clock: every
  relayed peer must enqueue identical setup.

## Sessions

- Everything outside the hosts reads the world through `SessionHost`. Per-frame reads are synchronous,
  off the mirrored snapshot. Other reads return promises of cloneable data: a frame shows the last answer
  through `LastAnswerCache` and puts the cache's `version` in its memo keys, while a click or an order
  awaits a fresh one.
- The mirror edits a snapshot's `entities` list in place. Whoever keeps a snapshot past the next tick
  copies the list first; the entity objects themselves never change.

## Snapshots

- Read which house a building is through `houseOf` (`game/snapshot/house.ts`). Building art resolves by
  look, never by tribe, because any seat may own any nation's look.
