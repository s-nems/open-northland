import type { MapRecordingLoader, MusicMap, SoundDriver } from '@open-northland/audio';
import type { ScriptMusic } from '@open-northland/data';
import type { MapMusicChoice } from '@open-northland/map-format';
import type { ScriptMusicChoice } from '@open-northland/sim';

/** A map's music and recordings, as a world plays them. */
export interface MapSoundtrack {
  /** The music the map or sub-map lists; null names none, and the player's nation's plays. */
  readonly listed: MapMusicChoice | null;
  /** The asset ids of the map's recordings, in the order a rule names one by its place. */
  readonly recordings: readonly string[];
  /** Reads a recording's bytes; null where the map's files cannot be read. */
  readonly load: MapRecordingLoader | null;
}

/** What music a rule plays once sounds as: what the map lists, a piece, or the map's recording; null
 *  where that is none, or a recording the map lacks. */
function onceMusic(soundtrack: MapSoundtrack, music: ScriptMusic): MusicMap['music'] {
  switch (music.kind) {
    case 'listed':
      return soundtrack.listed;
    case 'piece':
      return music.music;
    case 'recording': {
      const recording = soundtrack.recordings[music.recording];
      return recording === undefined ? null : { recording };
    }
  }
}

/** The music the viewer hears, and whether a rule chose it. */
export interface HeardMusic {
  readonly music: MusicMap['music'];
  readonly chosen: boolean;
}

/**
 * What the viewer of `seat` hears: the script's choice for his seat, else its choice for every seat,
 * else what the map lists. A viewer of no seat hears the choice for every seat. A recording the map
 * lacks plays what the map lists.
 */
export function heardMusic(
  soundtrack: MapSoundtrack,
  choices: readonly ScriptMusicChoice[],
  seat: number | null,
): HeardMusic {
  const listed: HeardMusic = { music: soundtrack.listed, chosen: false };
  const choice =
    (seat === null ? undefined : choices.find((each) => each.seat === seat)) ??
    choices.find((each) => each.seat === null);
  if (choice === undefined) return listed;
  const { music } = choice;
  switch (music.kind) {
    case 'listed':
      return listed;
    case 'piece':
      return { music: music.music, chosen: true };
    case 'recording': {
      const recording = soundtrack.recordings[music.recording];
      return recording === undefined ? listed : { music: { recording }, chosen: true };
    }
  }
}

/** The script's music on `driver`, over what `soundtrack` lists. */
export function createScriptMusic(
  soundtrack: MapSoundtrack,
  driver: Pick<SoundDriver, 'setMapMusic' | 'playMusicOnce'>,
) {
  return {
    music(choices: readonly ScriptMusicChoice[], seat: number | null): void {
      const heard = heardMusic(soundtrack, choices, seat);
      driver.setMapMusic(heard.music, heard.chosen);
    },
    musicOnce(music: ScriptMusic): void {
      const once = onceMusic(soundtrack, music);
      if (once !== null) driver.playMusicOnce(once);
    },
  };
}
