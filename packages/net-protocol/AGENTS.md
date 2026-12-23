# Net-protocol package contract

The wire protocol of [`NETWORK.md`](../../docs/NETWORK.md): messages, limits, parsers and the client's
transport.

- Import only types from `lockstep` and `sim`. The relay image ships this package without them, which
  keeps it free of game content. A constant both sides need is copied here and pinned by a test.
- The session descriptor and the command payload stay opaque JSON: the caller passes their parsers in. This
  package checks the wire's own shape and who an envelope acts for.
- Text that reaches another person goes through `parse/text.ts`: one printable line with a length cap.
- A change that one side of the current `PROTOCOL_VERSION` could not honour bumps it: a message shape, or
  the accepted values of a field both sides check, such as the fog modes. Update `NETWORK.md`, which
  states the version, in the same commit.
