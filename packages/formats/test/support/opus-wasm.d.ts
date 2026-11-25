/** The WebAssembly build of `@evan/opus` (libopus), whose decoder the tests read encoded files back with. */
declare module '@evan/opus/wasm/index.mjs' {
  export class Decoder {
    constructor(options: { channels: 1 | 2; sample_rate: 48000 });
    /** One Opus packet to interleaved signed 16-bit samples (bytes). */
    decode(packet: Uint8Array): Uint8Array;
    drop(): void;
  }
}
