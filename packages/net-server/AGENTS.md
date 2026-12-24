# Net-server package contract

The relay of a networked game ([`NETWORK.md`](../../docs/NETWORK.md)). It decides time, order, membership
and session settings, and nothing else.

- It never loads the sim, lockstep or game content: import them for types and tests only. That keeps the
  image free to share under [`LEGAL.md`](../../docs/LEGAL.md).
- It does not read a command payload or a blob. It stamps the seat of the connection on an envelope and
  forwards the rest unchanged; every client validates it with the sim's parser. A rule that needs the
  payload belongs in the sim. A ranked recording packs long lists in a payload by their shape alone
  (`packCommand`).
- Its one command of its own is `setAiControl` for a kicked seat. Clients refuse any other trusted
  envelope in a frame.
- New behavior goes into `src/relay/`, which has no sockets and no clock: the host and the tests feed it
  messages and `advance` calls. `src/host/` holds only what a deployment sees.
