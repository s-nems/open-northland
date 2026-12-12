import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FNV_OFFSET_BASIS,
  fnvHex,
  fnvMixWord,
  MUSIC_MANIFEST_VERSION,
  MusicManifestDocument,
  type MusicManifestTrack,
} from '@open-northland/data';
import { integratedLoudness, levellingGainDb, samplePeakDb } from '@open-northland/formats/audio/loudness';
import {
  decodeSegmentAudiopath,
  decodeSegmentTiming,
  musicTimeToSeconds,
} from '@open-northland/formats/audio/sgt';
import { errorMessage } from '../../errors.js';
import { statIfExists, writeFileWithParents } from '../../files.js';
import { reportMissing } from '../../report.js';
import { findPathCaseInsensitive, type SourceRoots } from '../../roots.js';
import { writeJsonFile } from '../content-tree.js';
import { interpretSegment } from './interpret.js';
import { encodeOgg } from './ogg-encode.js';
import { applyWavesReverb } from './reverb.js';
import { type DlsBank, dlsFileNames, loadDlsBanks, synthesizeEvents } from './synthesize.js';

/**
 * Music stage: render the `DataX/DM2` DirectMusic segments to one ogg track each. The performance
 * interpreter turns each segment into timed note/controller events; spessasynth synthesizes them
 * from the game's DLS banks. The authored Waves Reverb from each segment's embedded audiopath
 * applies to the whole mix (the original creates the music audiopath from the segment's own config;
 * deviation: it builds that path once, from the first segment played, where this render honours
 * each segment's own values).
 * The original plays a segment with infinite repeats and no break (repeat count -1), so each track carries two
 * passes: the first opens from silence, the second starts under the first's decay tails, and the
 * published loop points ring-loop that second pass. Both points come from the interpreter's own
 * segment-end frames, so they cannot drift from the events.
 * Deviation: the audiopath's 22050 Hz port rate is a synth-port request, not an output format, and
 * is not applied - the owned install's `music_mode 3` initialises the synth at 44100 Hz, and most
 * DLS samples are 44.1 kHz. Without `DataX/DM2` under the mod root, or a segment in it, the stage reports
 * the soundtrack missing and writes none.
 */

/** Synth render parameters: 44.1 kHz stereo, encoder quality ~mid VBR. */
const SAMPLE_RATE = 44100;
const CHANNELS = 2;
const VBR_QUALITY = 3;
/**
 * Brings the mix back inside full scale: 12 of the 64 segments peak above it once the reverb's wet
 * sum is added, and this scaling is what keeps them from clipping rather than a spare margin over
 * one. Uniform, so the files keep the original's relative loudness (original behavior: music level
 * follows only the master volume and the jingle duck); the manifest's per-track `gainDb` levels them
 * at playback instead. The runtime music bus undoes this file headroom. Anything that raises levels
 * here lands on 0 dBFS.
 */
const MASTER_GAIN = 10 ** (-3 / 20);
/**
 * Bump when this stage's own synthesis or post-processing (event replay, reverb, publish rate,
 * master gain) changes rendered bytes: the source fingerprint cannot see a code change, so a stored
 * manifest with another version marks every ogg stale.
 */
const RENDER_VERSION = 17;
/** Synthesized headroom over the two rendered passes, in whole seconds; trimmed away at encode. */
const RENDER_TAIL_S = 1;
/**
 * Longest segment this stage will render. `mtLength` is four unvalidated bytes that size every buffer
 * downstream, so a corrupt or hostile header must be rejected here rather than allocating from it. The
 * owned corpus tops out near 128 s per pass.
 */
const MAX_SEGMENT_S = 300;

export const MUSIC_DIR = 'music';
export const MUSIC_MANIFEST_NAME = 'manifest.json';

export interface MusicStageResult {
  /** Segments rendered this run. */
  readonly rendered: number;
  /** Segments whose up-to-date ogg was kept. */
  readonly kept: number;
  /** Segments that failed to decode or render (logged individually). */
  readonly failed: number;
  /** Why the stage did nothing, when it was skipped entirely. */
  readonly skipped?: string;
}

/**
 * What the stored oggs were rendered from: the manifest layout, this stage's render version and the
 * byte sizes of every segment and bank under `DataX/DM2`, not their mtimes, which a fresh unpack of
 * the same archive resets. A same-size edit therefore reads as unchanged, and the synthesizer and
 * encoder are pinned to exact versions in `package.json` because a caret bump would change rendered
 * bytes without changing anything this identity can see.
 */
interface RenderIdentity {
  readonly version: number;
  readonly renderVersion: number;
  readonly sources: string;
}

/** FNV-1a over the input sizes, so the manifest carries one short token instead of a file list. */
async function sourcesFingerprint(dm2: string, files: readonly string[]): Promise<string> {
  let hash = FNV_OFFSET_BASIS;
  for (const file of files) {
    const size = (await statIfExists(join(dm2, file)))?.size ?? 0;
    const text = `${file.toLowerCase()}:${size};`;
    for (let i = 0; i < text.length; i++) hash = fnvMixWord(hash, text.charCodeAt(i));
  }
  return fnvHex(hash);
}

interface StoredManifest extends RenderIdentity {
  /** The stored per-track rows, re-used verbatim for a kept ogg (its loop points and gain are not
   *  recomputed). */
  readonly tracks: ReadonlyMap<string, MusicManifestTrack>;
}

/** The identity and rows the stored manifest carries, or a blank one when there is none to trust: a
 *  manifest of another layout is not read at all, so every ogg re-renders. */
async function storedManifest(musicDir: string): Promise<StoredManifest> {
  try {
    const parsed = MusicManifestDocument.safeParse(
      JSON.parse(await readFile(join(musicDir, MUSIC_MANIFEST_NAME), 'utf8')),
    );
    if (parsed.success) {
      const { version, renderVersion, sources, tracks } = parsed.data;
      return { version, renderVersion, sources, tracks: new Map(Object.entries(tracks)) };
    }
  } catch {
    // No readable manifest: every ogg is stale.
  }
  return { version: 0, renderVersion: 0, sources: '', tracks: new Map() };
}

function skipMusic(reason: string): MusicStageResult {
  reportMissing('music', 'soundtrack', reason);
  return { rendered: 0, kept: 0, failed: 0, skipped: reason };
}

/**
 * Render every `*.sgt` under the mod's `DataX/DM2` into `<outDir>/music/<stem>.ogg` plus the track
 * manifest. Incremental: oggs rendered from the same inputs by the same version are kept. A segment
 * that fails leaves the others alone.
 */
export async function renderMusicStage(roots: SourceRoots, outDir: string): Promise<MusicStageResult> {
  const dm2 = await findPathCaseInsensitive(roots.data, ['DataX', 'DM2']);
  if (dm2 === undefined) return skipMusic('no DataX/DM2 under the mod root');
  const entries = await readdir(dm2, { withFileTypes: true });
  const segments = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.sgt'))
    .map((entry) => entry.name)
    .sort();
  if (segments.length === 0) return skipMusic('no segments in DataX/DM2');

  const musicDir = join(outDir, MUSIC_DIR);
  await mkdir(musicDir, { recursive: true });
  const sources = await sourcesFingerprint(dm2, [...segments, ...(await dlsFileNames(dm2))]);
  const stored = await storedManifest(musicDir);
  const sameInputs =
    stored.version === MUSIC_MANIFEST_VERSION &&
    stored.renderVersion === RENDER_VERSION &&
    stored.sources === sources;

  const manifest = new Map<string, MusicManifestTrack>();
  let banksPromise: Promise<Map<string, DlsBank>> | undefined;
  let rendered = 0;
  let kept = 0;
  let failed = 0;

  const renderOne = async (segment: string): Promise<void> => {
    const stem = segment.replace(/\.sgt$/i, '').toLowerCase();
    const file = `${stem}.ogg`;
    const outPath = join(musicDir, file);
    try {
      const segmentBytes = await readFile(join(dm2, segment));
      const timing = decodeSegmentTiming(segmentBytes);
      if (timing === undefined) throw new Error('no segh header');
      const totalS = musicTimeToSeconds(timing.lengthTicks, timing.tempos);
      if (!(totalS > 0) || totalS > MAX_SEGMENT_S) {
        throw new Error(`segment length ${timing.lengthTicks} ticks is out of range`);
      }
      const storedTrack = stored.tracks.get(stem);
      if (sameInputs && storedTrack !== undefined && (await statIfExists(outPath))?.isFile()) {
        manifest.set(stem, storedTrack);
        kept++;
        return;
      }
      const renderS = Math.ceil(totalS * 2) + RENDER_TAIL_S;
      const events = interpretSegment(segmentBytes, {
        sampleRate: SAMPLE_RATE,
        audioChannels: CHANNELS,
        renderSeconds: renderS,
      });
      const [loopStartFrame, loopEndFrame] = events.segmentEndFrames;
      if (loopStartFrame === undefined || loopEndFrame === undefined) {
        throw new Error('the render window did not reach two segment ends');
      }
      // Equal ends mean the frame clock never ran: no band ever opened a performance channel.
      if (loopEndFrame <= loopStartFrame) throw new Error('the segment opened no performance channel');
      if (banksPromise === undefined) banksPromise = loadDlsBanks(dm2);
      const banks = await banksPromise;
      const synthesized = await synthesizeEvents(events, banks, SAMPLE_RATE, renderS * SAMPLE_RATE);
      const audiopath = decodeSegmentAudiopath(segmentBytes);
      if (audiopath?.reverb !== undefined) {
        applyWavesReverb(synthesized, SAMPLE_RATE, audiopath.reverb);
      }
      for (const channel of synthesized) {
        for (let i = 0; i < channel.length; i++) channel[i] = (channel[i] ?? 0) * MASTER_GAIN;
      }
      if (loopEndFrame > (synthesized[0]?.length ?? 0)) {
        throw new Error(`second segment end at frame ${loopEndFrame} lies past the synthesized buffer`);
      }
      // Measured over the published file, both passes, after the uniform headroom scaling.
      const loudness = integratedLoudness(synthesized, loopEndFrame, SAMPLE_RATE);
      manifest.set(stem, {
        file,
        loopStartS: loopStartFrame / SAMPLE_RATE,
        loopEndS: loopEndFrame / SAMPLE_RATE,
        loudnessLufs: Number.isFinite(loudness) ? loudness : null,
        gainDb: levellingGainDb(loudness, samplePeakDb(synthesized, loopEndFrame)),
        segmentSha256: createHash('sha256').update(segmentBytes).digest('hex'),
      });
      await writeFileWithParents(
        outPath,
        await encodeOgg(synthesized, loopEndFrame, SAMPLE_RATE, VBR_QUALITY),
      );
      rendered++;
    } catch (err) {
      manifest.delete(stem);
      // Drop any ogg an earlier version left here: the keep check tests existence, not provenance, so
      // a survivor would be adopted as this version's render on the next run.
      await rm(outPath, { force: true });
      failed++;
      reportMissing('music', segment, errorMessage(err));
    }
  };

  // Interpretation, synthesis, and encoding are all main-thread CPU work; render sequentially.
  for (const segment of segments) {
    await renderOne(segment);
  }

  const tracks = Object.fromEntries([...manifest.entries()].sort(([a], [b]) => a.localeCompare(b)));
  await writeJsonFile(outDir, `${MUSIC_DIR}/${MUSIC_MANIFEST_NAME}`, {
    version: MUSIC_MANIFEST_VERSION,
    renderVersion: RENDER_VERSION,
    sources,
    tracks,
  });
  return { rendered, kept, failed };
}
