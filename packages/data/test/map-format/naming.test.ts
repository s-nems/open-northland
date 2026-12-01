import { describe, expect, it } from 'vitest';
import { BriefingShape } from '../../src/map-format/briefing.js';
import { MetaShape } from '../../src/map-format/meta.js';
import { ScriptShape } from '../../src/map-format/script.js';
import { TerrainShape } from '../../src/map-format/terrain.js';
import { TextsShape } from '../../src/map-format/texts.js';
import { namingViolations } from '../support/map-format/naming.js';

/** Where a name of a map document breaks a naming rule on purpose, each with its reason. */
const ALLOWED = {
  /** A picture's or recording's type is its media type. */
  camelCase: new Set([
    'meta.assets.type audio/ogg',
    'meta.assets.type image/png',
    'meta.assets.type image/webp',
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
  ]),
  discriminators: new Set([
    // An asset is told apart by its media type.
    'meta.assets type',
    // A placed person of no people holds neither tribe nor job.
    'script.units noPeople',
  ]),
  unitFree: new Set([
    // A siege's guard in people, as the module names it beside its refill.
    ...['base', 'perSeatStep', 'perSeatMax'],
    // Weather in ten-thousandths of full, and a room's ore as a multiple of its authored amount.
    ...['density', 'oreYield'],
  ]),
  /** A field of a rule line is always written, so both of its values are written. */
  booleans: /^script\.folders\.rules\.(conditions|actions)\./,
  /** Lists named by a mass noun, or by what the set's members share. */
  lists: new Set([
    ...['terrain.fish', 'script.start.weather', 'script.units.stock', 'script.units.experience'],
    ...['script.units.behavior', 'script.folders.rules.actions.behavior', 'script.units.equipment.misc'],
    ...['script.modules.siege.jobMix', 'script.victory', 'script.computer', 'briefing.pages.layout'],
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
      'script.modules.siege.porters.rangeNodes',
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
