# Briefing assets: measured

What the corpus's briefing pictures and voice recordings weigh against the caps of
[MAP-FORMAT.md](../../../formats/MAP-FORMAT.md) "Assets", what converting a recording to Ogg Opus costs in a browser page,
whether the game plays the result, and what a room envelope with 16 MiB and with 24 MiB of assets
weighs. Spike M0-S7; the 24 MiB envelope by M7-04. The probe scripts were throwaway and live outside the repository.

## Method

- **Corpus.** The generated `content/` of the current data pack: 179 maps, their `maps-index.json`
  voice lists, briefing picture blocks and menu pictures. Sub-maps are joined to their parent as
  MAP-FORMAT.md "Import of original maps" describes: 72 `StartSubMission` lines name 72 targets, each by
  one parent, which leaves 107 maps. Three of the 72 lines spell the opcode `StartSubmission` (the
  three sub-maps of `zdradziecka_mielizna`); a case-sensitive match finds 69. Equal bytes count once
  per map.
- **Recordings.** All 414 corpus clips are IMA ADPCM 4-bit, 44.1 kHz, mono WAV. Each was encoded with
  the pipeline's settings (`tools/asset-pipeline/src/stages/sounds/encode.ts`: libopus from
  `@evan/opus` 1.0.3 as WebAssembly, 48 kHz, 20 ms packets, complexity 10, VBR) at 24, 32 and
  48 kbit/s, mixed to mono, muxed by `packages/formats/src/audio/ogg-opus.ts`.
- **Upload test recording.** 60 s of synthetic Polish speech (macOS text to speech) with pink noise
  near -50 dBFS, as 48 kHz stereo 16-bit WAV, and the same audio converted to 44.1 kHz mono WAV,
  22.05 kHz IMA ADPCM WAV, float WAV, MP3, AAC in M4A and CAF, FLAC, Ogg Vorbis, Ogg Opus, WebM Opus
  and AIFF.
- **Browser.** Chromium 158 headless through Playwright, `--mute-audio`, one browser reused, on the
  reference machine (Apple M2 Pro, 10 cores). Other work ran on the machine: the one-minute load
  average is given beside each series. Every time is the median of 5 runs. Main-thread blocking is
  the longest `longtask` entry during a run.

## Corpus against the caps

| What | p50 | p90 | p99 | max | Over 1 MiB a recording or 16 MiB a map |
| --- | --- | --- | --- | --- | --- |
| Briefing picture (239 distinct PNG) | 40 KiB | 92 KiB | 143 KiB | 151 KiB, 574 x 434 | none over 2 MiB; the longest side is 593 px |
| Menu picture (65) | | | | 52 KiB, 350 px | none |
| Recording length (414) | 35.6 s | 76.3 s | 185 s | 263 s | |
| Recording as WAV | 0.75 MiB | 1.61 MiB | 3.91 MiB | 5.55 MiB | 131 over 1 MiB |
| Recording, Opus 24 kbit/s | 104 KiB | 226 KiB | 553 KiB | 777 KiB | none over 1 MiB |
| Recording, Opus 32 kbit/s | 138 KiB | 297 KiB | 726 KiB | 1,026 KiB | 1 |
| Recording, Opus 48 kbit/s | 204 KiB | 440 KiB | 1,073 KiB | 1,521 KiB | 6 |
| Assets of a map (107), Opus 24 kbit/s | 0.10 MiB | 1.65 MiB | 2.39 MiB | 14.46 MiB | none over 16 MiB |
| Assets of a map, Opus 32 kbit/s | 0.10 MiB | 2.04 MiB | 3.04 MiB | 18.98 MiB | 1 |
| Assets of a map, Opus 48 kbit/s | 0.10 MiB | 2.86 MiB | 4.32 MiB | 28.02 MiB | 1 |

Against the caps of MAP-FORMAT.md "Assets" (1.5 MiB a recording, 24 MiB a map, recordings at 32 kbit/s)
nothing is over: the longest clip is 1,026 KiB and the largest map 18.98 MiB.

32 maps carry recordings and 97 pictures. No map exceeds 32 MiB once converted; as WAV one does.
The most assets on one map is 94. The largest maps by asset bytes:

| Map | Sub-maps | Recordings | Languages | Minutes | WAV | Opus 24k | Opus 32k | Opus 48k | Pictures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `straznicypolnocy` | 2 | 90 | 2 | 82.3 | 104.2 MiB | 14.22 MiB | 18.74 MiB | 27.78 MiB | 0.24 MiB |
| `northland-campaign_02_01` | 0 | 8 | 4 | 11.7 | 14.8 MiB | 2.03 MiB | 2.68 MiB | 3.96 MiB | 0.36 MiB |
| `wonder-campaign_03_03` | 3 | 20 | 4 | 11.3 | 14.3 MiB | 1.96 MiB | 2.58 MiB | 3.83 MiB | 0.31 MiB |
| `wonder-campaign_03_01` | 1 | 16 | 4 | 11.2 | 14.2 MiB | 1.95 MiB | 2.57 MiB | 3.80 MiB | 0.16 MiB |
| `wonder-campaign_03_06` | 2 | 12 | 4 | 11.0 | 13.9 MiB | 1.92 MiB | 2.53 MiB | 3.75 MiB | 0.17 MiB |
| `northland-campaign_02_02` | 1 | 12 | 4 | 8.8 | 11.1 MiB | 1.53 MiB | 2.02 MiB | 2.99 MiB | 0.68 MiB |

`straznicypolnocy` alone, without its sub-maps, holds 96.3 MiB of WAV. It has one human seat, so it
never travels to a room; the 24 MiB map cap decides whether it loads at all. The most picture bytes on
one map is 0.70 MiB (`northland-campaign_02_04`).

The corpus's 298 minutes of speech encode in Node at about 51 times real time per bit rate under a
load of 10 to 20, so converting every shipped recording costs about 6 minutes of one core.

## Encoding in a browser page

60 s recording, WAV 48 kHz stereo unless named, pipeline settings.

| Scenario | Load | Wall | Encode step | Longest main-thread task |
| --- | --- | --- | --- | --- |
| 24 kbit/s, main thread | 90 to 97 | 762 ms | 731 ms | 759 ms |
| 24 kbit/s, worker | 90 to 97 | 758 ms | 728 ms | none |
| 32 kbit/s, main thread | 17 to 18 | 861 ms | 825 ms | 860 ms |
| 32 kbit/s, worker | 17 | 884 ms | 841 ms | none |
| 32 kbit/s, 44.1 kHz mono WAV, worker (resample 193 ms) | 21 | 1,114 ms | 852 ms | none |
| 32 kbit/s, 22.05 kHz IMA ADPCM WAV, worker | 25 | 1,070 ms | 867 ms | none |
| 32 kbit/s, MP3 through `decodeAudioData` (67 ms), then worker | 25 | 878 ms | 802 ms | none |
| 32 kbit/s, WebCodecs `AudioEncoder` (Chromium's libopus) | 28 | 580 ms | | none |
| 32 kbit/s, Node, the same code | 19 | 992 ms | | |

- **Same bytes in Node and in the browser.** The WebAssembly encoder gives byte-identical files in
  Node and in the page (24 kbit/s: 183,795 bytes, SHA-256 `2e6aa779913ccd76...`; 32 kbit/s: 243,115
  bytes, `eac9e6e96d5fbe6d...`), so one source recording gets one asset id at import and at upload.
  WebCodecs gives other bytes (243,626 at 32 kbit/s) and Node has no WebCodecs.
- **Output.** 60 s is 180 KiB at 24 kbit/s, 237 KiB at 32 and 353 KiB at 48. 1 MiB holds 5.7 minutes
  at 24 kbit/s, 4.3 at 32 and 2.9 at 48; 1.5 MiB, the recording cap, holds about 6.5 minutes at 32.
- **Decoding inputs.** WAV goes through `decodeWav` (`packages/formats/src/audio/wav.ts`), which reads
  8 and 16-bit PCM and IMA ADPCM, about 15 ms for 60 s. Everything else goes through
  `decodeAudioData` on an `OfflineAudioContext` at 48 kHz, 28 to 67 ms for 60 s with no long task;
  it is not available in a worker.

## Loading the encoder in a browser

- The package's WebAssembly entry (`@evan/opus/wasm`) reads its `.wasm` with Node's `fs` and `path`,
  and its main entry loads native `.node` binaries: neither bundles for a browser (esbuild: "Could not
  resolve fs").
- A loader of about 50 lines that instantiates the package's own `simd.wasm` through
  `WebAssembly.instantiateStreaming` and calls its exported `opus_encoder_*` functions works.
  Instantiating takes about 10 ms. The package is MIT, libopus BSD 3-clause.
- Download, loaded only when needed: `simd.wasm` 400,942 bytes (177,509 gzip, 149,671 brotli); the
  encode module (loader, mono mix, resample, WAV decode, Ogg mux) 8.9 KB minified, 4.1 KB gzip. The
  package's `opus.wasm` without SIMD (331,270 bytes) is the fallback for a browser without WebAssembly
  SIMD.

## Playback through the game

- **Sample cache.** `SampleCache` (`packages/audio/src/web/engine/sample-cache.ts`) given the encoded
  file as an absolute path decodes it through the context's `decodeAudioData` with no fallback
  warning: 48 kHz, exactly the input's 2,880,000 samples (pre-skip and end trim right), aligned with
  the source within one sample, 79 to 94 ms to decode 60 s. The same holds for the WebCodecs file.
- **Narration.** The briefing voice path does not play it: `Narration.play`
  (`packages/audio/src/web/engine/narration.ts`) decodes WAV synchronously with `decodeWav` and answers
  false for Ogg Opus bytes.
- **Safari.** Safari before 18.4 does not decode Ogg Opus. Game sounds fall back to their lossless
  copy there; a map's recording has none, so narration decodes it with the bundled libopus build
  (about 250 ms on the main thread for a 263 s mono clip at 32 kbit/s, Node on an Apple M-series
  machine at a load of 5). Electron is unaffected.

## Room envelope with 16 MiB of assets

The five documents of the largest map (`wielka_kolonizacja_iii_1_0`, 21.4 MB of JSON, 2.31 MiB gzip
as today's version 3 envelope) plus 16.0 MiB of real assets (113: the corpus's hypertext PNGs up to
2 MiB and Opus recordings at 32 kbit/s), assets as base64 strings in the JSON, gzip by
`CompressionStream` as `gzipText` does.

| Envelope | Inflated JSON | Gzip | On the wire (base64) |
| --- | --- | --- | --- |
| Real assets | 43,783,714 B (41.8 MiB) | 19,075,160 B (18.19 MiB) | 25,433,548 B (24.3 MiB) |
| 16 MiB of random bytes (upper bound) | 43,783,715 B | 19,268,531 B (18.38 MiB) | 25,691,376 B |

- Base64 inside the JSON costs nothing after gzip: the gzip is the documents' gzip plus the assets'
  raw size, within 1 percent. A binary envelope would not be smaller on the wire.
- Fits `MAX_BLOB_BYTES` (32 MiB, `packages/net-protocol/src/limits.ts`) with 13.8 MiB to spare and the
  relay's message bound `MAX_BLOB_MESSAGE_BYTES` (42.7 MiB). A 1000 x 1000 map's documents (about
  6.1 MB gzip, [lane-encoding.md](lane-encoding.md)) plus 16 MiB of assets also fit.
- **Joining player, Chromium, load 22:** base64 to bytes 5 ms, inflate 101 ms, `JSON.parse` 41 ms,
  assets from base64 4 ms, no long task. The sender's `JSON.stringify` and gzip: 942 ms, asynchronous.

## Room envelope with 24 MiB of assets

The envelope version 7 the game sends (`packages/app/src/content/transfer/`), measured through its own
writer and reader: a header, the documents as JSON, then the files as binary. Documents of the largest
map (`wielka_kolonizacja_iii_1_0`, its five v1 documents) and 129 assets: its menu picture and 128
corpus recordings at 32 kbit/s, 25,156,421 bytes, 9,403 under the 24 MiB cap. Chromium 159 headless
through Playwright, muted, on the reference machine; one-minute load average 23 to 47 from other work.
Times are medians of 5 runs unless listed one by one.

| What | Measured |
| --- | --- |
| Inflated envelope | 31,487,572 B (30.03 MiB); 8.4 MB less than with the files as base64 in the JSON |
| Gzip | 26,284,075 B (25.07 MiB): 6.93 MiB under `MAX_BLOB_BYTES` |
| On the wire (base64) | 35,045,436 B (33.42 MiB): under `MAX_BLOB_MESSAGE_BYTES` (42.7 MiB) |
| Sender: check, write and compress, in the worker | 1.2 s, no main-thread task over 50 ms |
| The same on the page's thread, for comparison | 1,833 ms, longest task 1,121 ms |
| Joiner: decode and check | 993 ms in one main-thread task, behind the verify notice |
| of it: inflate, `JSON.parse` of the documents, base64 and file slices | 69 ms, 7 ms, 13 ms |
| of it: the checks of the 129 files | 605 ms, 439 ms of it SHA-256 in JavaScript (`@noble/hashes`); WebCrypto hashes the same in 13 ms |
| Over a local relay, two pages: join to the verified map kept | 4.8, 4.9 and 5.2 s |
| Joiner's JavaScript heap | peak 367 to 410 MiB, about 160 MiB before the delivery |
| The editor's „Pokój” measure of the same, in the worker | 1.4 s, no main-thread task over 50 ms |

- The gzip is the documents' gzip plus the assets' raw size, as the 16 MiB measure found: the
  computed 26.4 MiB was 1.3 MiB high, since today's v1 documents gzip smaller than the version 3
  envelope's. Base64 inside the JSON had cost 0.1 MiB of gzip and 8.4 MB of inflated text.
- At 10 Mbit/s the joiner receives the 35.0 MB in about 28 s, at 50 Mbit/s in about 5.6 s (computed
  from the wire size); the creator's upload of its one deposit takes as long at the same rate. The
  relay keeps the text of a deposited map for the room's life, so one room holds up to one blob text
  of `MAX_BLOB_BYTES`, about 42.7 MiB, as before.
- The receiver's bounds are in [NETWORK.md](../../../NETWORK.md) "Maps": an envelope inflates to at
  most 92,285,964 bytes and the JSON parser sees at most the documents' bound; the room map cache
  keeps four transfer texts.

## Upload formats in Chromium

| Kind | Decoded | Refused |
| --- | --- | --- |
| Recording | WAV 8 and 16-bit PCM and IMA ADPCM (`decodeWav`); WAV float, MP3, AAC in M4A, FLAC, Ogg Vorbis, Ogg Opus, WebM Opus (`decodeAudioData`) | AIFF, CAF |
| Picture (`createImageBitmap`) | PNG, JPEG, GIF (first frame), BMP, WebP, AVIF | TIFF, HEIC; TGA is read by no browser |

A photograph as PNG grows fast. A photo-like synthetic picture converted through `createImageBitmap`
and `OffscreenCanvas.convertToBlob`:

| Longest side | PNG | JPEG 90 | WebP 90 | PNG encode |
| --- | --- | --- | --- | --- |
| 2048 px | 5.23 MiB | 435 KiB | 283 KiB | 138 ms |
| 1600 px | 3.35 MiB | 284 KiB | 200 KiB | 69 ms |
| 1280 px | 2.23 MiB | 197 KiB | 150 KiB | 44 ms |
| 1024 px | 1.47 MiB | 138 KiB | 109 KiB | 26 to 47 ms |
| 800 px | 0.93 MiB | 89 KiB | 74 KiB | 18 ms |

The mission book draws a picture in a 318 x 230 CSS px box and enlarges it at most 1.25 times
(`FIGURE`, `packages/app/src/hud/dom/mission-book/markup.ts`).

## Decided

- **Rate.** Recordings are encoded at 32 kbit/s (MAP-FORMAT.md "Recording conversion"): it is near common
  practice for speech in Opus, and the sources are old recordings that are already lossy. No listening
  test was run; the waveform signal-to-noise ratio (17 dB at every rate) is no measure of a perceptual
  codec.

## Not settled

- Electron's codec set (AAC, MP3), Firefox and Safari were not tested.
- The PNG sizes of photographs come from a synthetic picture; real photographs differ.
- The test recording is cleaner than a microphone; the corpus clips are the real speech sample.
- Load averages of 17 to 97 mean the absolute times are pessimistic; the ratios hold.
