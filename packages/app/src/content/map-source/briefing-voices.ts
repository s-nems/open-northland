import {
  NARRATION_IDLE,
  type NarrationRate,
  type NarrationState,
  type SoundDriver,
} from '@open-northland/audio';
import { type BriefingVoice, briefingVoiceKey, isLanguage } from '@open-northland/data';
import { type AssetId, type BriefingDocument, editorPageClips } from '@open-northland/data/map-format';
import { diag } from '../../diag/log.js';
import type { ContentFetch } from '../url.js';
import { assetFileSuffix, mapFilePath } from './files.js';
import { findMapSource, type MapSource } from './sources.js';

/** A map's briefing recordings: which clips it holds, and each one's encoded bytes, or null when it
 *  holds none. */
export interface BriefingVoiceLoader {
  has(voice: BriefingVoice): boolean;
  load(voice: BriefingVoice): Promise<Uint8Array | null>;
}

/** Where a narration line plays: the sound driver's narration transport. */
export type NarrationSink = Pick<
  SoundDriver,
  | 'narrate'
  | 'narrationAvailable'
  | 'pauseNarration'
  | 'resumeNarration'
  | 'seekNarration'
  | 'stopNarration'
  | 'narrationState'
  | 'setNarrationRate'
>;

const SILENT: BriefingVoiceLoader = { has: () => false, load: async () => null };

/** `mapId`'s briefing recordings, the ones its pages list. A map awaiting a rebuild or download has
 *  none. */
export async function mapBriefingVoices(
  mapId: string | null,
  briefing: BriefingDocument | null,
  find: (mapId: string) => Promise<MapSource | null> = findMapSource,
): Promise<BriefingVoiceLoader> {
  if (mapId === null || briefing === null) return SILENT;
  const source = await find(mapId);
  if (source === null || source.stale) return SILENT;
  return recordedVoices(source.entry.id, voiceRecordings(briefing), source.fetch);
}

/** The recording each clip a page speaks plays, by `briefingVoiceKey`. A converted map numbers its
 *  clips per language across the map, as its source's `sfx/<lang>/` folder does, and an editor page's
 *  voice blocks speak the clips `editorPageClips` numbers on from them, so one table serves every page. */
export function voiceRecordings(briefing: BriefingDocument): ReadonlyMap<string, AssetId> {
  const recordings = new Map<string, AssetId>();
  const add = (lang: string, clip: number, asset: AssetId): void => {
    if (!isLanguage(lang)) return;
    const key = briefingVoiceKey({ lang, id: clip });
    if (!recordings.has(key)) recordings.set(key, asset);
  };
  const editorClips = editorPageClips(briefing);
  for (const page of briefing.pages) {
    if ('layout' in page) {
      const clips = editorClips.get(page.id) ?? [];
      const voices = page.layout.filter((block) => block.kind === 'voice');
      voices.forEach((block, at) => {
        const clip = clips[at];
        if (clip === undefined) return;
        for (const [lang, asset] of Object.entries(block.assets)) add(lang, clip, asset);
      });
      continue;
    }
    for (const [lang, clips] of Object.entries(page.voices ?? {})) {
      for (const [clip, asset] of Object.entries(clips)) add(lang, Number(clip), asset);
    }
  }
  return recordings;
}

/** Loads the `recordings` through `files`, each at most once per world. */
function recordedVoices(
  mapId: string,
  recordings: ReadonlyMap<string, AssetId>,
  files: ContentFetch,
): BriefingVoiceLoader {
  const clips = new Map<AssetId, Promise<Uint8Array | null>>();
  return {
    has: (voice) => recordings.has(briefingVoiceKey(voice)),
    load(voice) {
      const asset = recordings.get(briefingVoiceKey(voice));
      if (asset === undefined) return Promise.resolve(null);
      let clip = clips.get(asset);
      if (clip === undefined) {
        clip = loadClip(mapFilePath(mapId, assetFileSuffix({ id: asset, type: 'audio/ogg' })), files);
        clips.set(asset, clip);
      }
      return clip;
    },
  };
}

async function loadClip(path: string, files: ContentFetch): Promise<Uint8Array | null> {
  try {
    const response = await files(path);
    if (response.ok) return new Uint8Array(await response.arrayBuffer());
    diag.warn('content', 'briefing voice missing', { path, status: response.status });
    return null;
  } catch (error) {
    diag.warn('content', 'briefing voice unreadable', { path, error: String(error) });
    return null;
  }
}

const sameVoice = (a: BriefingVoice, b: BriefingVoice): boolean => a.lang === b.lang && a.id === b.id;

/** The clip the player stands on: its bytes once loaded, and a pause pressed while it still loads. */
interface Line {
  readonly voice: BriefingVoice;
  clip: Uint8Array | null;
  pauseOnLoad: boolean;
}

/** Speaks one clip at a time into `sink` at `rate`: a clip that loads after a later play or a stop stays
 *  silent. A clip that does not load or that the sink refuses stays unavailable for the world. */
export function briefingVoicePlayer(
  voices: BriefingVoiceLoader,
  sink: NarrationSink,
  rate: NarrationRate = 1,
  onRateChange: (rate: NarrationRate) => void = () => {},
) {
  let tempo = rate;
  sink.setNarrationRate(tempo);
  let turn = 0;
  let current: Line | null = null;
  const refused = new Set<string>();

  const refuse = (line: Line): void => {
    refused.add(briefingVoiceKey(line.voice));
    if (current === line) current = null;
  };
  const narrate = (line: Line, clip: Uint8Array, paused: boolean): void => {
    void sink.narrate(clip, { paused }).then(
      (spoken) => {
        if (!spoken) refuse(line);
      },
      () => refuse(line),
    );
  };

  const start = (voice: BriefingVoice): void => {
    const mine = ++turn;
    sink.stopNarration();
    if (refused.has(briefingVoiceKey(voice))) {
      current = null;
      return;
    }
    const line: Line = { voice, clip: null, pauseOnLoad: false };
    current = line;
    void voices
      .load(voice)
      .then((clip) => {
        if (mine !== turn) return;
        if (clip === null) {
          refuse(line);
          return;
        }
        line.clip = clip;
        narrate(line, clip, line.pauseOnLoad);
      })
      .catch((error: unknown) => {
        refuse(line);
        diag.warn('content', 'briefing voice unplayable', { error: String(error) });
      });
  };

  return {
    has: (voice: BriefingVoice): boolean => voices.has(voice),
    /** Sound is on and `voice`'s clip has not failed to load or play. */
    available: (voice: BriefingVoice): boolean =>
      sink.narrationAvailable() && !refused.has(briefingVoiceKey(voice)),
    play: start,
    stop(): void {
      turn++;
      current = null;
      sink.stopNarration();
    },
    toggle(voice: BriefingVoice): void {
      if (current === null || !sameVoice(current.voice, voice)) {
        start(voice);
        return;
      }
      if (current.clip === null) {
        current.pauseOnLoad = !current.pauseOnLoad;
        return;
      }
      const { status } = sink.narrationState();
      if (status === 'playing' || status === 'waiting') sink.pauseNarration();
      else if (status === 'idle') narrate(current, current.clip, false);
      else sink.resumeNarration();
    },
    seek(voice: BriefingVoice, atS: number): void {
      if (current !== null && sameVoice(current.voice, voice) && current.clip !== null)
        sink.seekNarration(atS);
    },
    rate: (): NarrationRate => tempo,
    setRate(next: NarrationRate): void {
      if (next === tempo) return;
      tempo = next;
      sink.setNarrationRate(next);
      onRateChange(next);
    },
    state(): NarrationState & { readonly voice: BriefingVoice | null } {
      if (current === null) return { voice: null, ...NARRATION_IDLE };
      if (current.clip === null)
        return {
          voice: current.voice,
          status: current.pauseOnLoad ? 'paused' : 'waiting',
          positionS: 0,
          durationS: 0,
        };
      return { voice: current.voice, ...sink.narrationState() };
    },
  };
}
