# Net-client package contract

One client of a relayed session ([`NETWORK.md`](../../docs/NETWORK.md#the-client)). The host supplies the
world through `WorldPort` and does all the drawing.

- The client runs in a dedicated worker in the app and under Node in tests. The DOM lib is on only for
  types such as `WebSocket` and `CompressionStream`, so the compiler does not stop you from using
  `document` or `window`, which are missing there.
- Hash with `@noble/hashes`, not `crypto.subtle`: browsers leave that out on a plain HTTP LAN address.
- What the display reads of the lobby and session changes in `RelayState.apply`. The app's main thread
  mirrors the client by applying the same messages, so a field the client sets elsewhere does not reach it.
- The snapshot encoding is read by every other client in the room, so a change to it bumps
  `PROTOCOL_VERSION`.
