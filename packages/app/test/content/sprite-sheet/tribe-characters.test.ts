import {
  indexAtlasFrames,
  type SpriteAtlas,
  type SpriteLayer,
  type TextureSource,
} from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { OPEN_CHEST_ATOMIC } from '../../../src/catalog/atomics.js';
import {
  JOB_BABY_MALE,
  JOB_CIVILIST,
  JOB_HERO_SWORD,
  JOB_HEROINE_BOW,
  JOB_SCOUT,
  JOB_SOLDIER_SPEAR,
  JOB_SOLDIER_SPEAR_WOODEN,
  JOB_SOLDIER_SWORD,
  JOB_SOLDIER_UNARMED,
  JOB_TRADER,
  JOB_WOMAN,
} from '../../../src/catalog/jobs.js';
import type { BobSeqRow, ContentIr, JobGraphicsRow } from '../../../src/content/ir/rows.js';
import { CHARACTER_SPECS, tribeLooks } from '../../../src/content/settler-gfx/index.js';
import type { LoadedLook, ResolvedLook } from '../../../src/content/sprite-sheet/character-looks.js';
import { tribeCharacters } from '../../../src/content/sprite-sheet/tribe-characters.js';

/**
 * One civilization's character table: which body each spec ends on, and what it borrows from the base
 * tribe. A tribe authors only part of the roster - the weresnake and the werewolf author a soldier and
 * nothing else - so the merge decides what the other jobs wear.
 */

const VIKING = 1;
const FRANK = 2;
const WERESNAKE = 5;
const BOBS = 'data/engine2d/bin/bobs';

const CIVILIAN_SEQS = ['human_man_generic_walk', 'human_man_generic_wait'];
const WARRIOR_SEQS = ['human_man_warrior_empty_walk', 'human_man_warrior_empty_wait'];

function row(tribe: number, job: number, body: string): JobGraphicsRow {
  return { tribe, job, body: `${BOBS}/${body}.bmd`, heads: [], randomPalettes: [] };
}

const ir: ContentIr = {
  jobGraphics: [
    row(VIKING, JOB_CIVILIST, 'cr_hum_body_00'),
    row(VIKING, JOB_SOLDIER_UNARMED, 'cr_hum_body_05'),
    row(VIKING, JOB_HERO_SWORD, 'cr_hum_body_60'),
    row(FRANK, JOB_CIVILIST, 'cr_hum_body_30'),
    row(FRANK, JOB_SOLDIER_UNARMED, 'cr_hum_body_32'),
    // The weresnake authors a soldier and no civilian at all.
    row(WERESNAKE, JOB_SOLDIER_UNARMED, 'cr_hum_body_70'),
  ],
};

const source = {} as TextureSource;
function layer(): SpriteLayer {
  const atlas: SpriteAtlas = indexAtlasFrames(64, 64, [
    { bobId: 0, rect: { x: 0, y: 0, width: 8, height: 8 }, offsetX: 0, offsetY: 0 },
  ]);
  return { source, atlas };
}
function seqs(names: readonly string[]): Map<string, BobSeqRow> {
  return new Map(names.map((name, i) => [name, { name, start: i * 8, length: 8 }]));
}

/** Every look the tribe resolves, with the bodies named in `decoded` loaded and the rest missing. */
function inputsFor(
  tribe: number,
  decoded: readonly string[],
  names = [...CIVILIAN_SEQS, ...WARRIOR_SEQS],
  source: ContentIr = ir,
) {
  const looks = new Map<string, ResolvedLook[]>();
  for (const [specId, chain] of tribeLooks(source, tribe)) {
    looks.set(
      specId,
      chain.map((look) => ({ ...look, bodyStem: look.bodyBmd, headStems: [], indexed: true })),
    );
  }
  const layersByBody = new Map<string, LoadedLook>(
    decoded.map((stem) => [stem, { body: layer(), headsByStem: new Map() }]),
  );
  const sequencesByBody = new Map(decoded.map((stem) => [stem, seqs(names)]));
  return { looks: looks as never, layersByBody, sequencesByBody, sequences: seqs(names) };
}

describe('tribeCharacters', () => {
  it('keeps wooden and iron spear bodies distinct by job and by equipped weapon', () => {
    const tribe = 3;
    const woodenGood = 139;
    const ironGood = 140;
    const spearIr: ContentIr = {
      jobGraphics: [
        row(tribe, JOB_CIVILIST, 'cr_hum_body_50'),
        row(tribe, JOB_SOLDIER_SPEAR_WOODEN, 'cr_hum_body_72'),
        row(tribe, JOB_SOLDIER_SPEAR, 'cr_hum_body_52'),
      ],
    };
    const inputs = inputsFor(
      tribe,
      ['cr_hum_body_50', 'cr_hum_body_72', 'cr_hum_body_52'],
      [...CIVILIAN_SEQS, 'human_man_Warrior_spear_walk', 'human_man_Warrior_spear_wait'],
      spearIr,
    );
    const table = tribeCharacters(
      spearIr,
      [
        { typeId: woodenGood, id: 'spear_wooden' },
        { typeId: ironGood, id: 'spear_iron' },
      ],
      tribe,
      inputs,
    );
    if (table === undefined) throw new Error('the spear bodies must bind');
    const woodenBody = inputs.layersByBody.get('cr_hum_body_72')?.body;
    const ironBody = inputs.layersByBody.get('cr_hum_body_52')?.body;
    expect(table.byJob[JOB_SOLDIER_SPEAR_WOODEN]?.body).toBe(woodenBody);
    expect(table.byJob[JOB_SOLDIER_SPEAR]?.body).toBe(ironBody);
    // Equipment takes precedence over the job, so its table must preserve the distinction too.
    expect(table.byWeaponGood?.[woodenGood]?.body).toBe(woodenBody);
    expect(table.byWeaponGood?.[ironGood]?.body).toBe(ironBody);
  });

  it('builds each spec on the body its own tribe names', () => {
    const vikingIn = inputsFor(VIKING, ['cr_hum_body_00', 'cr_hum_body_05']);
    const frankIn = inputsFor(FRANK, ['cr_hum_body_30', 'cr_hum_body_32']);
    const viking = tribeCharacters(ir, [], VIKING, vikingIn);
    const frank = tribeCharacters(ir, [], FRANK, frankIn);
    // The civilian record's body backs the default look, and the soldier record's the soldier jobs.
    expect(viking?.default.body).toBe(vikingIn.layersByBody.get('cr_hum_body_00')?.body);
    expect(viking?.byJob[JOB_SOLDIER_UNARMED]?.body).toBe(vikingIn.layersByBody.get('cr_hum_body_05')?.body);
    expect(frank?.default.body).toBe(frankIn.layersByBody.get('cr_hum_body_30')?.body);
    expect(frank?.byJob[JOB_SOLDIER_UNARMED]?.body).toBe(frankIn.layersByBody.get('cr_hum_body_32')?.body);
  });

  it('pins a hero job to its unique decoded body ahead of equipped weapon looks', () => {
    const inputs = inputsFor(VIKING, ['cr_hum_body_00', 'cr_hum_body_05', 'cr_hum_body_60']);
    const sequencesByBody = new Map(inputs.sequencesByBody);
    sequencesByBody.set('cr_hum_body_60', seqs(['hero_walk', 'hero_wait']));
    const heroIr: ContentIr = {
      ...ir,
      gfxWalkAtomics: [
        {
          tribe: VIKING,
          job: JOB_HERO_SWORD,
          goodType: 0,
          bodySeq: 'hero_walk',
          dirFrames: Array.from({ length: 8 }, () => [0]),
        },
      ],
      gfxAtomics: [
        {
          tribe: VIKING,
          job: JOB_HERO_SWORD,
          action: 2,
          bodySeq: 'hero_wait',
          mode: 1,
          dirFrames: [[0]],
        },
      ],
    };
    const table = tribeCharacters(heroIr, [], VIKING, { ...inputs, sequencesByBody });
    const uniqueBody = inputs.layersByBody.get('cr_hum_body_60')?.body;

    expect(table?.byJob[JOB_HERO_SWORD]?.body).toBe(uniqueBody);
    expect(table?.fixedByJob?.[JOB_HERO_SWORD]?.body).toBe(uniqueBody);
  });

  it('lights every hero glow but the Frankish heroine slot, which draws Santa Claus', () => {
    const heroes = [JOB_HERO_SWORD, JOB_HEROINE_BOW];
    const bodies = ['cr_hum_body_60', 'cr_hum_body_63'];
    const heroIr: ContentIr = {
      jobGraphics: [...(ir.jobGraphics ?? []), ...heroes.map((job, i) => row(VIKING, job, bodies[i] ?? ''))],
      gfxWalkAtomics: heroes.map((job) => ({
        tribe: VIKING,
        job,
        goodType: 0,
        bodySeq: 'hero_walk',
        dirFrames: Array.from({ length: 8 }, () => [0]),
      })),
      gfxAtomics: heroes.map((job) => ({
        tribe: VIKING,
        job,
        action: 2,
        bodySeq: 'hero_wait',
        mode: 1,
        dirFrames: [[0]],
      })),
    };
    const inputs = inputsFor(VIKING, ['cr_hum_body_00', 'cr_hum_body_05', ...bodies], undefined, heroIr);
    const sequencesByBody = new Map(inputs.sequencesByBody);
    for (const body of bodies) sequencesByBody.set(body, seqs(['hero_walk', 'hero_wait']));
    const viking = tribeCharacters(heroIr, [], VIKING, { ...inputs, sequencesByBody });
    // The Franks author neither hero here, so both slots inherit the viking looks.
    const frank = tribeCharacters(
      heroIr,
      [],
      FRANK,
      inputsFor(FRANK, ['cr_hum_body_30', 'cr_hum_body_32'], undefined, heroIr),
      viking,
    );

    expect(viking?.fixedByJob?.[JOB_HERO_SWORD]?.glow).toBe('always');
    expect(viking?.fixedByJob?.[JOB_HEROINE_BOW]?.glow).toBe('always');
    expect(frank?.fixedByJob?.[JOB_HERO_SWORD]?.glow).toBe('always');
    expect(frank?.fixedByJob?.[JOB_HEROINE_BOW]?.glow).toBe('never');
  });

  it('resolves a hero that authors no action rows through its baseJob chain, on its own body', () => {
    const inputs = inputsFor(VIKING, ['cr_hum_body_00', 'cr_hum_body_05', 'cr_hum_body_60']);
    const sequencesByBody = new Map(inputs.sequencesByBody);
    sequencesByBody.set('cr_hum_body_60', seqs(['hero_walk', 'hero_wait', 'civilist_pick_up']));
    // The chest bend sits on the civilian, which the hero's `gfxJobs` never name: only the
    // `baseJob` chain 44 -> 34 -> 31 -> 6 reaches it, and the hero's own body draws that clip.
    const jobs = [
      { typeId: JOB_HERO_SWORD, baseJob: JOB_SOLDIER_SWORD },
      { typeId: JOB_SOLDIER_SWORD, baseJob: JOB_SOLDIER_UNARMED },
      { typeId: JOB_SOLDIER_UNARMED, baseJob: JOB_CIVILIST },
      { typeId: JOB_CIVILIST },
    ];
    const chainIr: ContentIr = {
      ...ir,
      jobs,
      gfxWalkAtomics: [{ tribe: VIKING, job: JOB_HERO_SWORD, goodType: 0, bodySeq: 'hero_walk' }],
      gfxAtomics: [
        { tribe: VIKING, job: JOB_HERO_SWORD, action: 2, bodySeq: 'hero_wait', mode: 1, dirFrames: [[0]] },
        {
          tribe: VIKING,
          job: JOB_CIVILIST,
          action: OPEN_CHEST_ATOMIC,
          bodySeq: 'civilist_pick_up',
          dirFrames: [[0, 1]],
        },
      ],
    };
    const chest = (content: ContentIr) =>
      tribeCharacters(content, [], VIKING, { ...inputs, sequencesByBody })?.byJob[JOB_HERO_SWORD]?.binding
        .byAtomic?.[OPEN_CHEST_ATOMIC];
    expect(chest(chainIr)).toEqual({ start: 16, frameLists: [[0, 1]] });
    // Cut the chain below the unarmed soldier and the civilian's record is out of reach.
    const cut = jobs.map((job) => (job.typeId === JOB_SOLDIER_UNARMED ? { typeId: job.typeId } : job));
    expect(chest({ ...chainIr, jobs: cut })).toBeUndefined();
  });

  it('leaves unseen the adult jobs whose baseJob chain reaches no record of the tribe', () => {
    const jobs = [
      { typeId: JOB_WOMAN },
      { typeId: JOB_CIVILIST },
      { typeId: JOB_SCOUT, baseJob: JOB_CIVILIST },
      { typeId: JOB_SOLDIER_UNARMED, baseJob: JOB_CIVILIST },
      { typeId: JOB_SOLDIER_SWORD, baseJob: JOB_SOLDIER_UNARMED },
    ];
    const chainIr: ContentIr = { ...ir, jobs };
    const base = tribeCharacters(
      chainIr,
      [],
      VIKING,
      inputsFor(VIKING, ['cr_hum_body_00', 'cr_hum_body_05']),
    );
    // The weresnake has a soldier and no civilian: its soldiers draw, its woman and scout draw nothing.
    const snake = tribeCharacters(chainIr, [], WERESNAKE, inputsFor(WERESNAKE, ['cr_hum_body_70']), base);
    expect(snake?.byJob[JOB_SOLDIER_UNARMED]).not.toBe(base?.byJob[JOB_SOLDIER_UNARMED]);
    expect([...(snake?.unseenJobs ?? [])].sort((a, b) => a - b)).toEqual([
      JOB_WOMAN,
      JOB_CIVILIST,
      JOB_SCOUT,
    ]);
  });

  it('is undefined for a tribe with no bodies and no base to borrow from', () => {
    expect(tribeCharacters(ir, [], WERESNAKE, inputsFor(WERESNAKE, []))).toBeUndefined();
    expect(tribeCharacters(null, [], VIKING, inputsFor(VIKING, []))).toBeUndefined();
  });

  it('advances the look chain past a body that decoded but binds nothing', () => {
    // The frank spearman chain is [own body, plain soldier]; a first body whose pool draws no walk and no
    // wait must fall through to the next entry rather than dropping the spec to the civilian.
    const inputs = inputsFor(FRANK, ['cr_hum_body_30', 'cr_hum_body_32']);
    const unbindable = new Map(inputs.sequencesByBody);
    unbindable.set('cr_hum_body_32', seqs(['unrelated_clip']));
    const table = tribeCharacters(ir, [], FRANK, { ...inputs, sequencesByBody: unbindable });
    // Job 31's own body binds nothing, so the spec takes the civilian body behind it in the chain.
    expect(table?.byJob[JOB_SOLDIER_UNARMED]).toBeUndefined();
    expect(table?.default).toBeDefined();
  });

  it('drops a feet-calibrated body and its silhouette by the same shift', () => {
    // The baby lib's authored hotspots float its sprite above the anchor, so its spec declares a shift.
    // Body and silhouette print from one anchor, so a twin left unshifted would float at the head.
    const shift = CHARACTER_SPECS.baby.feetShiftY;
    const babyIr: ContentIr = {
      jobGraphics: [...(ir.jobGraphics ?? []), row(VIKING, JOB_BABY_MALE, 'cr_hum_body_22')],
    };
    const inputs = inputsFor(
      VIKING,
      ['cr_hum_body_00', 'cr_hum_body_22'],
      ['human_child_baby_generic_crouch', 'human_child_baby_generic_wait', ...CIVILIAN_SEQS],
      babyIr,
    );
    const shadow = layer();
    const body = inputs.layersByBody.get('cr_hum_body_22');
    if (body === undefined) throw new Error('the baby body must be loaded');
    inputs.layersByBody.set('cr_hum_body_22', { ...body, body: { ...body.body, shadow } });

    const baby = tribeCharacters(babyIr, [], VIKING, inputs)?.youngByJob?.[JOB_BABY_MALE];

    const bodyOffset = baby?.body.atlas.frames.get(0)?.offsetY;
    const shadowOffset = baby?.body.shadow?.atlas.frames.get(0)?.offsetY;
    expect(shift).toBeGreaterThan(0);
    expect(bodyOffset).toBe(shift);
    expect(shadowOffset).toBe(shift);
    // An uncalibrated look keeps both layers verbatim.
    const civilian = tribeCharacters(babyIr, [], VIKING, inputs)?.default;
    expect(civilian?.body.atlas.frames.get(0)?.offsetY).toBe(0);
  });

  it("drives a tribe's carts on the base tribe's driving body under the tribe's own palette and heads", () => {
    const DRIVE_SEQS = [...CIVILIAN_SEQS, 'human_man_z00Trader_walk', 'human_man_z01TraderOx_walk'];
    const headLayer = (bobs: number): SpriteLayer => ({
      source: {} as TextureSource,
      atlas: indexAtlasFrames(
        64,
        64,
        Array.from({ length: bobs }, (_, bobId) => ({
          bobId,
          rect: { x: 0, y: 0, width: 8, height: 8 },
          offsetX: 0,
          offsetY: -8,
        })),
      ),
    });
    // The viking body and head draw the walk, the wait and both driving clips; the frankish ones end
    // before the driving clips, as the decoded sets do.
    const vikingHead = headLayer(DRIVE_SEQS.length * 8);
    const frankHead = headLayer(CIVILIAN_SEQS.length * 8);
    const withHead = (tribe: number, body: string, names: readonly string[], head: SpriteLayer) => {
      const inputs = inputsFor(tribe, [body], [...names]);
      const looks = new Map(
        [...(inputs.looks as Map<string, ResolvedLook[]>)].map(([specId, chain]) => [
          specId,
          chain.map((look) => ({ ...look, headStems: ['head'] })),
        ]),
      );
      const layersByBody = new Map([[body, { body: layer(), headsByStem: new Map([['head', head]]) }]]);
      return { ...inputs, looks: looks as never, layersByBody };
    };
    const viking = tribeCharacters(
      ir,
      [],
      VIKING,
      withHead(VIKING, 'cr_hum_body_00', DRIVE_SEQS, vikingHead),
    );
    const frank = tribeCharacters(
      ir,
      [],
      FRANK,
      withHead(FRANK, 'cr_hum_body_30', CIVILIAN_SEQS, frankHead),
      viking,
    );
    const vikingTrader = viking?.byJob[JOB_TRADER];
    const frankTrader = frank?.byJob[JOB_TRADER];
    expect(vikingTrader?.binding.cartDrive).toBeDefined();
    expect(vikingTrader?.cartDriver).toBeUndefined();
    expect(frankTrader?.binding.cartDrive).toBeUndefined();
    const driver = frankTrader?.cartDriver;
    expect(driver?.body).toBe(vikingTrader?.body);
    expect(driver?.binding.cartDrive).toBe(vikingTrader?.binding.cartDrive);
    expect(driver?.palette).toBe(frankTrader?.palette);
    expect(driver?.heads).toHaveLength(1);
    expect(driver?.heads?.[0]?.source).toBe(frankHead.source);
    expect(driver?.heads?.[0]?.source).not.toBe(vikingHead.source);
    // The first handcart frame, past the walk and the wait, now draws the frankish head.
    const handcartStart = CIVILIAN_SEQS.length * 8;
    expect(frankHead.atlas.frames.has(handcartStart)).toBe(false);
    expect(driver?.heads?.[0]?.atlas.frames.has(handcartStart)).toBe(true);
  });
});
