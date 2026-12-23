# Audio package contract

`packages/audio` turns snapshots and sim events into sound. It never calls back into the simulation.

- `src/data/` decides what is audible and stays pure: randomness and time come in as parameters. Web Audio,
  clocks, fetches and playback state live in `src/web/`.
- Cull positional sound to the viewport and bound ambient scans, so the cost follows the screen, not the map.
- Bind a sim event or content row to a sound in the bank data, not by a content id in playback code. A
  binding by a settler's job means the job he is played as (`playedJobOf`).
- A checkout without a decoded sound bank still boots, silently. Remember a failed fetch, or a missing file
  is requested again on every event.
