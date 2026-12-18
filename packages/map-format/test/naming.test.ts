import { MAP_MUSIC_NAMES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MetaShape } from '../src/meta.js';
import { ScriptShape } from '../src/script/document.js';
import { TerrainShape } from '../src/terrain/document.js';
import { BriefingShape } from '../src/texts/briefing.js';
import { TextsShape } from '../src/texts/document.js';
import { namingViolations } from './support/naming.js';

/** Where a name of a map document breaks a naming rule on purpose, each with its reason. */
const ALLOWED = {
  /** An asset's type is its media type. */
  camelCase: new Set([
    'meta.assets.type audio/ogg',
    'meta.assets.type image/png',
    'meta.assets.type image/webp',
    'meta.assets.type text/vtt',
    'meta.assets.type video/webm',
  ]),
  stems: new Set([
    // A person plays the seat: the lobby's and the roster's word for it.
    'script.seats.control human',
    'script.lobby.offers.allowed human',
    // The menu lists of the game are named for a single player.
    'meta.listing.types singlePlayer',
    'meta.listing.types userSinglePlayer',
    // A separate map is named by the campaign and mission numbers its listing carries.
    'meta.listing.campaignMission campaignMission',
    'meta.listing.campaignMission.mission mission',
    'script.folders.rules.actions.map.mission mission',
    // The flags of a pair of seats: locked, hidden, without details, met without a word.
    'script.relationFlags relationFlags',
    // Map music is named by the original's pieces, its `Mission_*` ones among them.
    ...['meta.listing.music', 'meta.subMaps.music', 'script.folders.rules.actions.music'].flatMap((path) =>
      MAP_MUSIC_NAMES.filter((name) => name.includes('Mission') || name.startsWith('mission')).map(
        (name) => `${path} ${name}`,
      ),
    ),
  ]),
  discriminators: new Set([
    // An asset is told apart by its media type.
    'meta.assets type',
    // A placed person of no people holds neither tribe nor job.
    'script.units noPeople',
  ]),
  unitFree: new Set([
    // Weather in ten-thousandths of full, and a room's ore as a multiple of its authored amount.
    ...['density', 'oreYield'],
    // A counter counts what its map's rules say it counts.
    ...['start', 'value'],
    // An answer to a question is named by its place among the question's answers.
    ...['answer', 'computerAnswer'],
  ]),
  /** A field of a rule line is always written, so both of its values are written; so is the switch a
   *  `setParts` task turns its parts to. */
  booleans: /^script\.folders\.rules\.(conditions|actions)\.|^script\.computer\.tasks\.on$/,
  /** Lists named by a mass noun, or by what the set's members share. */
  lists: new Set([
    ...['terrain.fish', 'script.start.weather', 'script.units.stock', 'script.units.experience'],
    ...['script.units.behavior', 'script.folders.rules.actions.behavior', 'script.units.equipment.misc'],
    ...['script.victory', 'script.computer', 'briefing.pages.layout', 'script.buttons.cost'],
    ...['script.lobby.hidden', 'script.lobby.offers.allowed', 'script.computer.switchedOff'],
  ]),
};

describe('the names of every map document', () => {
  it('are camelCase words of the glossary, kinds tell members apart, numbers say units, flags are true, lists plural', () => {
    const { paths, ...broken } = namingViolations(
      {
        terrain: TerrainShape,
        script: ScriptShape,
        meta: MetaShape,
        texts: TextsShape,
        briefing: BriefingShape,
      },
      ALLOWED,
    );
    const deep = [
      'terrain.objects.owners.seats.encoding',
      'script.computer.civilians.target',
      'script.folders.rules.actions.withCaptain',
      'briefing.pages.converted.*.views.group',
    ];
    expect(
      deep.filter((path) => !paths.has(path)),
      'the walk reaches every document',
    ).toEqual([]);
    expect(broken).toEqual({
      camelCase: [],
      stems: [],
      discriminators: [],
      units: [],
      booleans: [],
      lists: [],
    });
  });
});
