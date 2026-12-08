import type { MapMusic, OwnMapMusic } from '@open-northland/data';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';

type MusicWords = EditorMessages['texts']['map']['musicPieces'];
type MusicKind = keyof MusicWords['kinds'];
type MusicSubject = keyof MusicWords['subjects'];

/** What a map music piece is, read off its stored name: of the original's, whose it is, what it plays
 *  for, and its number among the pieces of that kind where there are several; of our own, its title. */
type MusicPiece =
  | { readonly subject: MusicSubject; readonly kind: MusicKind; readonly number?: number }
  | { readonly own: OwnMapMusic };

const MUSIC_PIECES: Readonly<Record<MapMusic, MusicPiece>> = {
  cultureViking: { subject: 'vikings', kind: 'peace' },
  cultureFranken: { subject: 'franks', kind: 'peace' },
  cultureByzanz: { subject: 'byzantines', kind: 'peace' },
  cultureArabs: { subject: 'saracens', kind: 'peace' },
  attackViking: { subject: 'vikings', kind: 'battle' },
  attackFranken: { subject: 'franks', kind: 'battle' },
  attackByzanz: { subject: 'byzantines', kind: 'battle' },
  attackArabs: { subject: 'saracens', kind: 'battle' },
  missionViking1: { subject: 'vikings', kind: 'mission', number: 1 },
  missionFranken1: { subject: 'franks', kind: 'mission', number: 1 },
  missionFranken2: { subject: 'franks', kind: 'mission', number: 2 },
  missionByzanz1: { subject: 'byzantines', kind: 'mission', number: 1 },
  missionByzanz2: { subject: 'byzantines', kind: 'mission', number: 2 },
  missionByzanz3: { subject: 'byzantines', kind: 'mission', number: 3 },
  missionByzanz4: { subject: 'byzantines', kind: 'mission', number: 4 },
  missionArabs1: { subject: 'saracens', kind: 'mission', number: 1 },
  missionArabs2: { subject: 'saracens', kind: 'mission', number: 2 },
  missionArabs3: { subject: 'saracens', kind: 'mission', number: 3 },
  missionMidgard1: { subject: 'midgard', kind: 'mission', number: 1 },
  missionMidgard2: { subject: 'midgard', kind: 'mission', number: 2 },
  addonMissionArabs1: { subject: 'saracens', kind: 'addonMission', number: 1 },
  addonMissionArabs2: { subject: 'saracens', kind: 'addonMission', number: 2 },
  addonMissionFranken1: { subject: 'franks', kind: 'addonMission', number: 1 },
  addonMissionFranken2: { subject: 'franks', kind: 'addonMission', number: 2 },
  addonMissionFranken3: { subject: 'franks', kind: 'addonMission', number: 3 },
  addonMissionNordland: { subject: 'nordland', kind: 'addonMission' },
  addonMissionUnderworld: { subject: 'underworld', kind: 'addonMission' },
  addonMissionAsgard: { subject: 'asgard', kind: 'addonMission' },
  colossalBossBattle: { own: 'colossalBossBattle' },
};

/** „Wikingowie: misja 1”: how the music picker names `piece`, beside the name the map stores. */
export function musicLabel(piece: MapMusic, words: MusicWords): string {
  const read = MUSIC_PIECES[piece];
  if ('own' in read) return words.own[read.own];
  const { subject, kind, number } = read;
  const parts = { subject: words.subjects[subject], kind: words.kinds[kind] };
  return number === undefined
    ? formatMessage(words.piece, parts)
    : formatMessage(words.numbered, { ...parts, number });
}
