# Lockstep package contract

`packages/lockstep` describes a session and decides when its next tick may run. It holds no game state, and
the same driver runs in a browser worker, Electron and a headless Node client, so the caller passes elapsed
time in.

- Single-player runs the same driver over `LoopbackTransport`. Do not add a separate single-player path.
- `GameSession` holds what the session chose. What the map itself fixes (diplomacy, starting units, seats
  that never die) stays in the map. Every field except `localSeat` is the same on every client, and
  `parseGameSession` checks each one, because the sender is another player's client.
- A manual save goes through `SessionDriver.captureSave`, which adds the orders already accepted for later
  ticks. A reconnect snapshot must not carry them: the relay sends those frames again, and they would apply
  twice.
