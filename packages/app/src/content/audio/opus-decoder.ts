/// <reference types="vite/client" />
// Vite resolves only a literal specifier here: the formats package's `OGG_OPUS_DECODER_WASM`.
import opusWasmUrl from '@evan/opus/wasm/opus.wasm?url';
import { loadOggOpusDecoder, type OggOpusDecoder } from '@open-northland/formats/audio/opus';
import { bundledWasm } from '../bundled-wasm.js';

/** The Ogg Opus decoder over the libopus build bundled beside this module. */
export async function bundledOggOpusDecoder(): Promise<OggOpusDecoder> {
  return loadOggOpusDecoder(await bundledWasm(opusWasmUrl, 'Recording decoder is unavailable'));
}
