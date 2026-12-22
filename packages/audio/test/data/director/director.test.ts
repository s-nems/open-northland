import type { GfxPattern, SoundBank, TerrainPattern } from '@open-northland/data';
import type { Camera, PlayedJobOf } from '@open-northland/render/data';
import { ONE, tileToScreen } from '@open-northland/render/data';
import type { Entity, SimEvent, WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  type AudioTerrain,
  authoredVolumeGain,
  buildSoundIndex,
  DEFAULT_AUTHORED_VOLUME,
  defaultBindings,
  directAudio,
  HOUSE_CRASH_MIN_BUILT,
  MAX_AMBIENT_BEDS,
  type SoundBindings,
} from '../../../src/index.js';

/**
 * The pure director: sim events + snapshot + camera → the sounds that should be audible. Action SFX are
 * viewport-culled + positioned; life-event jingles are screen-gated to their event's position (the
 * defence alarm stays map-wide); unbound events are ignored; on-screen terrain drives ambient loops.
 * All headless - no AudioContext.
 */
const bank: SoundBank = {
  staticGroups: [
    { name: 'Hammer Wood', logicSoundTypes: [], sfx: [{ file: 'static/hammer01.wav', params: [80] }] },
    {
      name: 'Open Wooden Chest',
      logicSoundTypes: [],
      sfx: [{ file: 'static/woodenchest.wav', params: [80] }],
    },
    {
      name: 'Open Magical Chest',
      logicSoundTypes: [],
      sfx: [{ file: 'static/magicalchest.wav', params: [80] }],
    },
    { name: 'Woodcutter Axe', logicSoundTypes: [9], sfx: [{ file: 'static/axe01.wav', params: [80] }] },
    { name: 'Watering Can', logicSoundTypes: [13], sfx: [{ file: 'static/wateringcan.wav', params: [30] }] },
    // Combat impact groups, named by id like every cue group: the weapon's `soundtype_Hit` / `_NoHit`
    // tables carry the id onto the hit and miss events.
    {
      name: 'Weapon Sword Short Hit',
      logicSoundTypes: [82],
      sfx: [{ file: 'static/swordhit01.wav', params: [80] }],
    },
    {
      name: 'Weapon Sword Short Hit House',
      logicSoundTypes: [84],
      sfx: [{ file: 'static/swordhouse01.wav', params: [80] }],
    },
    { name: 'Weapon Bow Long', logicSoundTypes: [75], sfx: [{ file: 'static/bow01.wav', params: [80] }] },
    { name: 'Weapon Bow Hit', logicSoundTypes: [77], sfx: [{ file: 'static/arrowhit01.wav', params: [80] }] },
    {
      name: 'Weapon Bow Hit Wood',
      logicSoundTypes: [80],
      sfx: [{ file: 'static/arrowwood01.wav', params: [40] }],
    },
    {
      name: 'Weapon Bow Hit Dirt',
      logicSoundTypes: [79],
      sfx: [{ file: 'static/arrowdirt01.wav', params: [80] }],
    },
    {
      name: 'Weapon Bow Hit Water',
      logicSoundTypes: [78],
      sfx: [{ file: 'static/arrowwater01.wav', params: [80] }],
    },
    { name: 'House Crash', logicSoundTypes: [], sfx: [{ file: 'static/housecrash01.wav', params: [80] }] },
    // The viking voices `humans/sounds.cif` names below.
    { name: 'Man Get Hit', logicSoundTypes: [], sfx: [{ file: 'static/hit m 01.wav', params: [80] }] },
    { name: 'Woman Get Hit', logicSoundTypes: [], sfx: [{ file: 'static/hit f 01.wav', params: [80] }] },
    { name: 'Generic Viking Male', logicSoundTypes: [], sfx: [{ file: 'generic/m 01.wav', params: [40] }] },
    { name: 'Viking male ok 01', logicSoundTypes: [], sfx: [{ file: 'humantalk/m1ok01.wav', params: [80] }] },
    { name: 'Viking male ok 02', logicSoundTypes: [], sfx: [{ file: 'humantalk/m2ok01.wav', params: [80] }] },
    { name: 'Bear Sounds', logicSoundTypes: [], sfx: [{ file: 'generic/animals_bear01.wav', params: [80] }] },
    // The chat voice pair - like every cue group, resolved by its logicSoundType id.
    {
      name: 'SocialTalk Male',
      logicSoundTypes: [61],
      sfx: [{ file: 'voice/male_social.wav', params: [80] }],
    },
    {
      name: 'SocialTalk Female',
      logicSoundTypes: [62],
      sfx: [{ file: 'voice/female_social.wav', params: [80] }],
    },
  ],
  ambient: [
    {
      name: 'Meadow Green',
      patternGroups: ['meadow green'],
      landscapeGroups: [],
      sfx: [{ file: 'ambient/meadow1.wav', params: [0, 0, 0] }],
    },
  ],
  jingles: [
    { name: '', musicType: 27, sfx: [{ file: 'jingles/won.wav', params: [] }] },
    { name: '', musicType: 28, sfx: [{ file: 'jingles/lost.wav', params: [] }] },
    { name: '', musicType: 26, sfx: [{ file: 'jingles/jingles_housebuilt.wav', params: [] }] },
    { name: '', musicType: 23, sfx: [{ file: 'jingles/jingles_birth.wav', params: [] }] },
    { name: '', musicType: 25, sfx: [{ file: 'jingles/jingles_death.wav', params: [] }] },
    { name: '', musicType: 24, sfx: [{ file: 'jingles/jingles_civildefense.wav', params: [] }] },
    { name: '', musicType: 30, sfx: [{ file: 'jingles/jingles_openchest.wav', params: [] }] },
    { name: '', musicType: 22, sfx: [{ file: 'jingles/jingles_marriage.wav', params: [] }] },
  ],
  humanVoices: [
    {
      tribe: 1,
      voiceClass: 'male',
      scream: 'Man Get Hit',
      generic: 'Generic Viking Male',
      respondOk: ['Viking male ok 01', 'Viking male ok 02'],
      respondNo: [],
    },
    { tribe: 1, voiceClass: 'female', scream: 'Woman Get Hit', respondOk: [], respondNo: [] },
  ],
  attackAlerts: [],
  animalCalls: [{ tribe: 8, minCount: 1, probability: 10, group: 'Bear Sounds' }],
};
const gfxPatterns = [
  { id: 5, editGroups: ['meadow green'] },
  // Logic types 1 water and 2 land, for a map's own ground.
  { id: 6, editName: 'water 01', editGroups: [], logicType: 1 },
  { id: 7, editName: 'meadow 01', editGroups: [], logicType: 2 },
] as unknown as GfxPattern[];
const terrainPatterns = [
  { typeId: 1, patternId: 5, logicType: 2 }, // land
  { typeId: 3, patternId: 8, logicType: 1 }, // water
] as unknown as TerrainPattern[];

/** `logicSoundType` ids the fixture bank carries: the woodcutter's axe, the watering can and the chat
 *  voices. */
const SOUND_AXE = 9;
const SOUND_SOCIALTALK_MALE = 61;
const index = buildSoundIndex(bank, gfxPatterns, terrainPatterns);
const bindings = defaultBindings();

const CANVAS_W = 800;
const CANVAS_H = 600;
const entity = (id: number): Entity => id as Entity;
// Centre the camera on tile (5,5) - computed through the live projection so the fixture stays
// valid whatever the calibrated pitch/model is (a hand-baked offset broke on every recalibration).
const centre = tileToScreen(5, 5);
const camera: Camera = {
  offsetX: CANVAS_W / 2 - centre.x,
  offsetY: CANVAS_H / 2 - centre.y,
  scale: 1,
};

/** A snapshot at tile (5,5): a viking man (id 3) and a building (id 7), both owned by player 0, an
 *  unowned wild bear (id 9), and a viking woman (id 12) of player 1. */
function snapshotAt(events: readonly SimEvent[] = []): WorldSnapshot {
  const at = { x: 5 * ONE, y: 5 * ONE };
  return {
    tick: 1,
    entities: [
      {
        id: 3,
        components: { Position: at, Settler: { tribe: 1 }, Person: { person: true }, Owner: { player: 0 } },
      },
      { id: 7, components: { Position: at, Building: { buildingType: 2 }, Owner: { player: 0 } } },
      { id: 9, components: { Position: at, Settler: { tribe: 8 } } },
      {
        id: 12,
        components: {
          Position: at,
          Settler: { tribe: 1 },
          Person: { person: true },
          Female: { female: true },
          Owner: { player: 1 },
        },
      },
    ],
    events,
  };
}

function direct(
  events: readonly SimEvent[],
  opts: {
    terrain?: AudioTerrain;
    localPlayer?: number;
    bindings?: SoundBindings;
    visibleTile?: (col: number, row: number) => boolean;
    exploredTile?: (col: number, row: number) => boolean;
  } = {},
) {
  return directAudio({
    events,
    snapshot: snapshotAt(events),
    camera,
    canvasW: CANVAS_W,
    canvasH: CANVAS_H,
    index,
    bindings: opts.bindings ?? bindings,
    ...(opts.terrain !== undefined ? { terrain: opts.terrain } : {}),
    ...(opts.localPlayer !== undefined ? { localPlayer: opts.localPlayer } : {}),
    ...(opts.visibleTile !== undefined ? { visibleTile: opts.visibleTile } : {}),
    ...(opts.exploredTile !== undefined ? { exploredTile: opts.exploredTile } : {}),
  });
}

/** The fixture's jingles author no volume, so they play at the default's. */
const UNAUTHORED_GAIN = authoredVolumeGain(DEFAULT_AUTHORED_VOLUME);

describe('directAudio one-shots', () => {
  it.each(['playerWon', 'playerDefeated'] as const)(
    'plays the scripted %s jingle without replaying it at goal confirmation',
    (kind) => {
      expect(direct([{ kind, player: 1, scripted: true }], { localPlayer: 1 }).oneShots).toHaveLength(1);
      expect(
        direct([{ kind, player: 1, notificationAlreadySent: true }], { localPlayer: 1 }).oneShots,
      ).toEqual([]);
    },
  );
  it('does not invent a placement sound before any builder starts hammering', () => {
    const frame = direct([{ kind: 'buildingPlaced', entity: entity(7), at: { hx: 11, hy: 10 } }]);
    expect(frame.oneShots).toEqual([]);
  });

  it('plays the kind-specific chest sound and local-player open-chest jingle together', () => {
    const opened: SimEvent = {
      kind: 'chestOpened',
      chest: entity(12),
      chestKind: 'wooden',
      player: 0,
      at: { hx: 11, hy: 10 },
    };
    const frame = direct([opened], { localPlayer: 0 });
    expect(frame.oneShots.map((shot) => shot.files)).toEqual([
      ['jingles/jingles_openchest.wav'],
      ['static/woodenchest.wav'],
    ]);
    expect(frame.oneShots.map((shot) => shot.key)).toEqual([
      'chestOpened:11,10:jingle',
      'chestOpened:11,10:wooden',
    ]);
    expect(frame.oneShots[0]?.duckMusicMs).toBe(3000);

    expect(direct([opened], { localPlayer: 1 }).oneShots.map((shot) => shot.files)).toEqual([
      ['static/woodenchest.wav'],
    ]);
  });

  it("rings the house-built jingle for the local player's own on-screen building", () => {
    const frame = direct([{ kind: 'buildingFinished', entity: entity(7) }], { localPlayer: 0 });
    expect(frame.oneShots).toHaveLength(1);
    expect(frame.oneShots[0]?.files).toEqual(['jingles/jingles_housebuilt.wav']);
    expect(frame.oneShots[0]?.gain).toBeCloseTo(UNAUTHORED_GAIN, 5);
    expect(frame.oneShots[0]?.pan).toBe(0);
    expect(frame.oneShots[0]?.key).toBe('buildingFinished:7');
    // The house-built hold from the original's per-MusicType duck table.
    expect(frame.oneShots[0]?.duckMusicMs).toBe(3300);
  });

  it('positions an authored cue at the working settler, resolved by its logicSoundType', () => {
    const frame = direct([{ kind: 'atomicSound', entity: entity(3), soundType: SOUND_AXE }]);
    expect(frame.oneShots).toHaveLength(1);
    expect(frame.oneShots[0]?.files).toEqual(['static/axe01.wav']);
    expect(frame.oneShots[0]?.key).toBe(`atomicSound:${SOUND_AXE}:3`);
    // The swing's completion carries no sound of its own, so nothing doubles at the end of the swing.
    const done = direct([{ kind: 'atomicCompleted', entity: entity(3), atomicId: 24 }]);
    expect(done.oneShots).toHaveLength(0);
  });

  it('sounds a cue of a rider who stands nowhere on the map where the body it rides lies', () => {
    // A deck bowman has no position of his own; the building at (5,5) stands in for his ship.
    const aboard = entity(40);
    expect(direct([{ kind: 'atomicSound', entity: aboard, soundType: SOUND_AXE }]).oneShots).toEqual([]);
    const frame = direct([{ kind: 'atomicSound', entity: aboard, soundType: SOUND_AXE, from: entity(7) }]);
    expect(frame.oneShots).toHaveLength(1);
    expect(frame.oneShots[0]?.files).toEqual(['static/axe01.wav']);
    expect(frame.oneShots[0]?.key).toBe(`atomicSound:${SOUND_AXE}:40`);
  });

  it('crashes a finished or half-built house down at its node, and tears a fresh site down silently', () => {
    const razed = (built: number, upgrading?: boolean): SimEvent => ({
      kind: 'buildingDestroyed',
      entity: entity(7),
      player: 0,
      buildingType: 2,
      look: 1,
      built,
      ...(upgrading === true ? { upgrading } : {}),
      at: { hx: 11, hy: 10 },
    });
    expect(direct([razed(ONE)]).oneShots[0]?.files).toEqual(['static/housecrash01.wav']);
    expect(direct([razed(ONE)]).oneShots[0]?.key).toBe('buildingDestroyed:11,10');
    expect(direct([razed(HOUSE_CRASH_MIN_BUILT)]).oneShots).toHaveLength(1);
    expect(direct([razed(HOUSE_CRASH_MIN_BUILT - 1)]).oneShots).toHaveLength(0);
    expect(direct([razed(0)]).oneShots).toHaveLength(0);
    // A house re-opened for an upgrade counts the upgrade's own progress, yet falls as a whole house.
    expect(direct([razed(0, true)]).oneShots).toHaveLength(1);
  });
});

describe('directAudio combat SFX', () => {
  // Half-cell node (11,10) projects to the centred tile (5,5), so the emitter is on-screen and centred.
  const at = { hx: 11, hy: 10 };

  it('plays the impact the weapon listed for the victim, by id, and the struck man screams', () => {
    const frame = direct([
      {
        kind: 'combatHit',
        damage: 250,
        targetMaxHealth: 1000,
        attacker: entity(12),
        target: entity(3),
        weaponMainType: 3,
        soundType: 82,
        at,
      },
    ]);
    expect(frame.oneShots.map((s) => s.files)).toEqual([['static/swordhit01.wav'], ['static/hit m 01.wav']]);
    // Both are self-exclusive: a body blow and a scream never stack on a copy still sounding.
    expect(frame.oneShots.map((s) => s.exclusive)).toEqual(['wav', 'wav']);
    expect(frame.oneShots[0]?.key).toBe('combatHit:82:11,10');
    expect(frame.oneShots[1]?.key).toBe('scream:11,10');
    // A fight carries from far out: both fade in the slow impact layer, not with the work detail.
    expect(frame.oneShots.map((s) => s.layer)).toEqual(['impact', 'impact']);
  });

  it('lands a blow on a house with the house impact alone, layering freely, and no scream', () => {
    const frame = direct([
      {
        kind: 'combatHit',
        damage: 250,
        targetMaxHealth: 1000,
        attacker: entity(3),
        target: entity(7),
        soundType: 84,
        structure: true,
        at,
      },
    ]);
    expect(frame.oneShots.map((s) => s.files)).toEqual([['static/swordhouse01.wav']]);
    expect(frame.oneShots[0]?.exclusive).toBeUndefined();
  });

  it('leaves the bow release to the clip cue, thuds the arrow on hit and sounds a blocked one', () => {
    const loose = direct([
      {
        kind: 'projectileLaunched',
        projectile: entity(9),
        shooter: entity(3),
        target: entity(4),
        munitionType: 1,
        at,
      },
    ]);
    expect(loose.oneShots).toHaveLength(0);
    const hit = direct([
      {
        kind: 'projectileHit',
        damage: 250,
        targetMaxHealth: 1000,
        projectile: entity(9),
        shooter: entity(12),
        target: entity(3),
        munitionType: 1,
        soundType: 77,
        at,
      },
    ]);
    expect(hit.oneShots.map((s) => s.files)).toEqual([['static/arrowhit01.wav'], ['static/hit m 01.wav']]);
    // A blocked arrow sounds its block's group and no scream.
    const blocked = direct([
      {
        kind: 'arrowBlocked',
        projectile: entity(9),
        shooter: entity(12),
        target: entity(3),
        munitionType: 1,
        soundType: 77,
        at,
      },
    ]);
    expect(blocked.oneShots.map((s) => s.files)).toEqual([['static/arrowhit01.wav']]);
  });

  it("thuds a missed shot on a map by the logic type of its landing cell's ground pattern", () => {
    // Meadow with a water row at row 5, the same nodes as the grid above.
    const a = Array.from({ length: 100 }, (_, cell) => (Math.floor(cell / 10) === 5 ? 0 : 1));
    const terrain = { width: 10, height: 10, ground: { patterns: ['water 01', 'meadow 01'], a, b: a } };
    const shot = (where: { hx: number; hy: number }): SimEvent => ({
      kind: 'projectileMissed',
      projectile: entity(9),
      shooter: entity(3),
      munitionType: 1,
      missSounds: { '1': 78, '2': 79 },
      at: where,
    });
    expect(direct([shot(at)], { terrain }).oneShots.map((s) => s.files)).toEqual([
      ['static/arrowwater01.wav'],
    ]);
    expect(direct([shot({ hx: 11, hy: 8 })], { terrain }).oneShots.map((s) => s.files)).toEqual([
      ['static/arrowdirt01.wav'],
    ]);
  });

  it("rings a script's briefing and earthquake as centred full-gain cues", () => {
    const frame = direct([
      { kind: 'missionCutscene', mission: 1, page: 0, replay: false, seat: null },
      { kind: 'missionEarthquake', seconds: 3 },
    ]);
    expect(frame.oneShots).toEqual([
      { files: ['gui/briefing_popup.wav'], gain: 1, pan: 0, key: 'ui:briefing' },
      { files: ['misc/earthquak.wav'], gain: 1, pan: 0, key: 'ui:earthquake' },
    ]);
  });

  describe("a wielder's own sounds", () => {
    const mace = ['/audio/mace.ogg'];
    const swing = ['/audio/swing.ogg'];
    const SOLDIER = 31;
    const LONGSWORD_GOOD = 42;
    const wielder = { tribe: 3, job: 35 };
    const sounds = { ...wielder, blow: mace, cues: { 'Woodcutter Axe': swing } };
    /** The class a soldier's weapon good plays him as, the job a wielder's sounds key by. */
    const playedJobOf: PlayedJobOf = (who) => (who.weaponGood === LONGSWORD_GOOD ? wielder.job : who.jobType);
    /** The fixture snapshot plus the wielder (id 20) and a Viking of the same class (id 21), soldiers who
     *  hold the longsword. */
    const directWithWielders = (events: readonly SimEvent[]) => {
      const base = snapshotAt(events);
      const settler = (id: number, tribe: number) => ({
        id,
        components: {
          Position: { x: 5 * ONE, y: 5 * ONE },
          Settler: { tribe, jobType: SOLDIER },
          Equipment: { weapon: { goodType: LONGSWORD_GOOD, degreeOfUse: 0 } },
        },
      });
      return directAudio({
        events,
        snapshot: { ...base, entities: [...base.entities, settler(20, wielder.tribe), settler(21, 1)] },
        camera,
        canvasW: CANVAS_W,
        canvasH: CANVAS_H,
        index: { ...index, playedJobOf },
        bindings: { ...bindings, wielderSounds: [sounds] },
      });
    };

    it('rings his blow at the gain of the impact it replaces, and leaves others the listed one', () => {
      const blow = (attacker: number): SimEvent => ({
        kind: 'combatHit',
        damage: 250,
        targetMaxHealth: 1000,
        attacker: entity(attacker),
        target: entity(9),
        soundType: 82,
        at,
      });
      const frame = directWithWielders([blow(20), blow(21)]);
      const listed = frame.oneShots.find((s) => s.files[0] === 'static/swordhit01.wav');
      expect(frame.oneShots.map((s) => s.files)).toEqual([mace, ['static/swordhit01.wav']]);
      expect(frame.oneShots[0]?.gain).toBe(listed?.gain);
    });
  });
});

describe('directAudio death stinger owner filter', () => {
  const LOCAL = 0;
  const ENEMY = 1;

  it('rings the death jingle only for the local player’s own unit', () => {
    const mine = direct([{ kind: 'settlerDied', entity: entity(3), cause: 'damage', player: LOCAL }], {
      localPlayer: LOCAL,
    });
    expect(mine.oneShots).toHaveLength(1);
    expect(mine.oneShots[0]?.files).toEqual(['jingles/jingles_death.wav']);
  });

  it('stays silent for an enemy or wild-animal (null-owned) death', () => {
    const enemy = direct([{ kind: 'settlerDied', entity: entity(4), cause: 'damage', player: ENEMY }], {
      localPlayer: LOCAL,
    });
    expect(enemy.oneShots).toHaveLength(0);
    const beast = direct([{ kind: 'settlerDied', entity: entity(5), cause: 'damage', player: null }], {
      localPlayer: LOCAL,
    });
    expect(beast.oneShots).toHaveLength(0);
  });
});

describe('directAudio screen-gated jingles', () => {
  const LOCAL = 0;
  const ENEMY = 1;

  it("silences the jingle for another player's building and when no local player is set", () => {
    const enemyView = direct([{ kind: 'buildingFinished', entity: entity(7) }], { localPlayer: ENEMY });
    expect(enemyView.oneShots).toHaveLength(0);
    expect(direct([{ kind: 'buildingFinished', entity: entity(7) }]).oneShots).toHaveLength(0);
  });

  it('rings the birth jingle for an own on-screen newborn but not for an unowned animal', () => {
    const born = direct([{ kind: 'settlerBorn', entity: entity(3) }], { localPlayer: LOCAL });
    expect(born.oneShots).toHaveLength(1);
    expect(born.oneShots[0]?.files).toEqual(['jingles/jingles_birth.wav']);
    const wild = direct([{ kind: 'settlerBorn', entity: entity(9) }], { localPlayer: LOCAL });
    expect(wild.oneShots).toHaveLength(0);
  });

  it("rings the marriage jingle for the local player's own on-screen wedding only", () => {
    const at = { hx: 11, hy: 10 };
    const wedding = (player: number | null, where = at): SimEvent => ({
      kind: 'settlersMarried',
      a: entity(3),
      b: entity(12),
      player,
      at: where,
    });
    const ours = direct([wedding(LOCAL)], { localPlayer: LOCAL });
    expect(ours.oneShots.map((s) => s.files)).toEqual([['jingles/jingles_marriage.wav']]);
    expect(direct([wedding(1)], { localPlayer: LOCAL }).oneShots).toHaveLength(0);
    expect(direct([wedding(null)], { localPlayer: LOCAL }).oneShots).toHaveLength(0);
    expect(direct([wedding(LOCAL, { hx: 400, hy: 400 })], { localPlayer: LOCAL }).oneShots).toHaveLength(0);
  });

  it('keeps the defence alarm ringing map-wide, off screen included', () => {
    const events: readonly SimEvent[] = [{ kind: 'defenceAlarmRaised', entity: entity(7), player: LOCAL }];
    const frame = directAudio({
      events,
      snapshot: { tick: 1, entities: [], events },
      camera: { offsetX: 100_000, offsetY: 0, scale: 1 },
      canvasW: CANVAS_W,
      canvasH: CANVAS_H,
      index,
      bindings,
      localPlayer: LOCAL,
    });
    expect(frame.oneShots).toHaveLength(1);
    expect(frame.oneShots[0]?.files).toEqual(['jingles/jingles_civildefense.wav']);
    expect(frame.oneShots[0]?.duckMusicMs).toBe(5000);
    expect(frame.oneShots[0]?.gain).toBeCloseTo(UNAUTHORED_GAIN, 5);
  });
});

describe('directAudio ambient', () => {
  const meadow: AudioTerrain = { width: 10, height: 10, typeIds: new Array(100).fill(1) };

  it('activates the terrain ambient bed under the viewport with a positive gain', () => {
    const frame = direct([], { terrain: meadow });
    expect(frame.ambient).toHaveLength(1);
    expect(frame.ambient[0]?.name).toBe('Meadow Green');
    expect(frame.ambient[0]?.file).toBe('ambient/meadow1.wav');
    expect(frame.ambient[0]?.gain).toBeGreaterThan(0);
  });

  it('hears the explored ground, under the grey too, and nothing the viewer never explored', () => {
    const full = direct([], { terrain: meadow }).ambient[0];
    // Explored but out of sight everywhere: the terrain still shows, so the bed sounds in full.
    expect(direct([], { terrain: meadow, visibleTile: () => false }).ambient[0]).toEqual(full);
    expect(direct([], { terrain: meadow, exploredTile: () => false }).ambient).toEqual([]);
  });
});

describe('directAudio ambient on a decoded map ground', () => {
  /** The shipped data's shape: every land typeId names the meadow pattern as its representative, so
   *  only the ground triangles tell water, forest, meadow and beach apart. */
  const bed = (name: string, group: string, file: string) => ({
    name,
    patternGroups: [group],
    landscapeGroups: [],
    sfx: [{ file, params: [0, 0, 0] }],
  });
  const shoreBank: SoundBank = {
    ...bank,
    ambient: [
      bed('Meadow Green', 'meadow green', 'ambient/meadow1.wav'),
      bed('Water See', 'water 2x2', 'ambient/water3.wav'),
      bed('Forest', 'meadow megadark', 'ambient/forest2.wav'),
      bed('Beach', 'sand 2x2', 'ambient/beach2.wav'),
    ],
  };
  const MEADOW_TYPE = 1;
  const shorePatterns = [
    { id: 4, editName: 'meadow 01', editGroups: ['meadow all', 'meadow green'] },
    { id: 20, editName: 'block water 00 00 00', editGroups: ['water 2x2', 'water all'] },
    { id: 21, editName: 'Meadow MegaDark 00 00 00', editGroups: ['meadow all', 'meadow megadark'] },
    { id: 22, editName: 'block beach 00 00 00', editGroups: ['sand 2x2', 'sand all'] },
  ] as unknown as GfxPattern[];
  const shoreIndex = buildSoundIndex(shoreBank, shorePatterns, [
    { typeId: MEADOW_TYPE, patternId: 4, logicType: 2 },
  ] as unknown as TerrainPattern[]);

  // Slots into the ground's pattern list, in the map's own order.
  const WATER = 0;
  const FOREST = 1;
  const MEADOW = 2;
  const BEACH = 3;
  const SIDE = 10;
  /** Water on the left three columns, forest on the next three, meadow on the next three and a one-
   *  column beach strip on the right edge; both triangles of a cell carry its pattern. */
  const slotAt = (col: number): number => (col < 3 ? WATER : col < 6 ? FOREST : col < 9 ? MEADOW : BEACH);
  const slots = Array.from({ length: SIDE * SIDE }, (_, i) => slotAt(i % SIDE));
  const shore: AudioTerrain = {
    width: SIDE,
    height: SIDE,
    typeIds: new Array(SIDE * SIDE).fill(MEADOW_TYPE),
    ground: {
      patterns: ['block water 00 00 00', 'Meadow MegaDark 00 00 00', 'meadow 01', 'block beach 00 00 00'],
      a: slots,
      b: slots,
    },
  };
  const beds = (terrain: AudioTerrain) =>
    directAudio({
      events: [],
      snapshot: snapshotAt(),
      camera,
      canvasW: CANVAS_W,
      canvasH: CANVAS_H,
      index: shoreIndex,
      bindings,
      terrain,
    }).ambient;

  it('sounds the beds of the ground patterns on screen, not the representative the typeIds share', () => {
    const { ground: _ground, ...typeIdsOnly } = shore;
    expect(beds(typeIdsOnly).map((b) => b.name)).toEqual(['Meadow Green']);
    const shoreBeds = beds(shore);
    expect(shoreBeds).toHaveLength(MAX_AMBIENT_BEDS);
    expect(shoreBeds.map((b) => b.name).sort()).toEqual(['Forest', 'Meadow Green', 'Water See']);
  });
});

describe('authored cue one-shots', () => {
  it("keeps a fogged settler silent while leaving the map's own events fog-agnostic", () => {
    const events: readonly SimEvent[] = [
      { kind: 'atomicSound', entity: entity(3), soundType: SOUND_SOCIALTALK_MALE },
      { kind: 'vehicleCreated', entity: entity(7), vehicleType: 1, at: { hx: 11, hy: 10 } },
    ];
    const frame = direct(events, { visibleTile: () => false });
    expect(frame.oneShots.map((s) => s.key)).toEqual(['vehicleCreated:11,10']);
  });
});
