import type { SoundBank } from '@open-northland/data';
import type { Camera } from '@open-northland/render/data';
import type { HalfCellNode, WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { JINGLE_DEATH, JINGLE_TECHNOLOGY } from '../../../src/data/bank/bindings.js';
import { AlertDesk, noticeVoiceShot } from '../../../src/data/cues/alerts.js';
import {
  ALERT_DUCK_DB,
  ATTACK_ALERT_GAIN,
  ATTACK_ALERT_INTERVAL_S,
  ATTACK_ALERT_MIN_GAP_S,
  AttackAlerts,
  type AttackReport,
  authoredVolumeGain,
  buildSoundIndex,
  defaultBindings,
  IMMEDIATE_JINGLES,
  JINGLE_COOLDOWN_MAX_S,
  NOTICE_CUE_INTERVAL_S,
  notificationShot,
  type OneShot,
  OneShotArbiter,
  SoundDriver,
  VOICE_MUSIC_DUCK_DB,
} from '../../../src/index.js';
import { FakeContext, flush, servingSoundBanks } from '../../support/fake-audio.js';

/**
 * The attack alert and the notices' sounds: when the alert sounds (off screen only, once per place per
 * interval, sooner for a new front), how the alert lane ranks it against the jingles, and the notice
 * voices and cues. Positions are half-cell nodes; one node is 34 world px across and 9.5 down at 1:1.
 */

const CANVAS_W = 800;
const CANVAS_H = 600;
const view = { camera: { offsetX: 0, offsetY: 0, scale: 1 } as Camera, canvasW: CANVAS_W, canvasH: CANVAS_H };
/** A view panned far right, off every node the tests hit. */
const awayView = { ...view, camera: { offsetX: -100_000, offsetY: 0, scale: 1 } as Camera };

const ON_SCREEN: HalfCellNode = { hx: 10, hy: 10 };
/** 884 world px across: past the screen's right edge, inside the band its sounds fade out over. */
const JUST_PAST_EDGE: HalfCellNode = { hx: 26, hy: 10 };
/** 1054 world px across: past that band. */
const PAST_EARSHOT: HalfCellNode = { hx: 31, hy: 10 };
const OFF_SCREEN: HalfCellNode = { hx: 100, hy: 10 };
/** 340 world px from {@link OFF_SCREEN}: the same front. */
const SAME_FRONT: HalfCellNode = { hx: 110, hy: 10 };
const base = (at: HalfCellNode): AttackReport => ({ front: 'base', at });
const units = (at: HalfCellNode): AttackReport => ({ front: 'units', at });

describe('attack alerts', () => {
  it('stays silent for a hit just off screen that the player still hears', () => {
    expect(new AttackAlerts().decide([base(JUST_PAST_EDGE)], view, 0)).toBeNull();
    expect(new AttackAlerts().decide([base(PAST_EARSHOT)], view, 0)).toEqual(base(PAST_EARSHOT));
  });

  it('alerts an off-screen place once per interval while it stays under attack', () => {
    const alerts = new AttackAlerts();
    expect(alerts.decide([units(OFF_SCREEN)], view, 0)).toEqual(units(OFF_SCREEN));
    expect(alerts.decide([units(SAME_FRONT)], view, ATTACK_ALERT_INTERVAL_S - 1)).toBeNull();
    expect(alerts.decide([units(SAME_FRONT)], view, ATTACK_ALERT_INTERVAL_S)).toEqual(units(SAME_FRONT));
  });

  it('keeps quiet about a fight the player watched and then turned away from', () => {
    const alerts = new AttackAlerts();
    expect(alerts.decide([base(ON_SCREEN)], view, 0)).toBeNull();
    expect(alerts.decide([base(ON_SCREEN)], awayView, 1)).toBeNull();
    expect(alerts.decide([base(ON_SCREEN)], awayView, 1 + ATTACK_ALERT_INTERVAL_S)).toEqual(base(ON_SCREEN));
  });

  it('escalates from people hit in the field to the settlement hit at the same place', () => {
    const alerts = new AttackAlerts();
    expect(alerts.decide([units(OFF_SCREEN)], view, 0)).not.toBeNull();
    expect(alerts.decide([base(SAME_FRONT)], view, ATTACK_ALERT_MIN_GAP_S)).toEqual(base(SAME_FRONT));
    expect(alerts.decide([units(SAME_FRONT)], view, 2 * ATTACK_ALERT_MIN_GAP_S)).toBeNull();
  });
});

/** The volume the data authors for the sighs. */
const SIGH_VOLUME = 40;
/** The volume the synthetic alert pools author: the settlement's full, the field's lower. */
const SETTLEMENT_ALERT_VOLUME = 100;
const FIELD_ALERT_VOLUME = 80;

/** Synthetic tribe type ids: one with its own pools, one sharing the settlement pool, one without rows. */
const LOCAL_TRIBE = 1;
const SHARING_TRIBE = 5;
const SILENT_TRIBE = 3;
/** A tribe whose only row names a group the bank lacks. */
const UNBANKED_TRIBE = 4;

const SHORT_SETTLEMENT_TAKE = 'attack-alerts/local/settlement1.wav';
const LONG_SETTLEMENT_TAKE = 'attack-alerts/local/settlement2.wav';
const SETTLEMENT_TAKES = [SHORT_SETTLEMENT_TAKE, LONG_SETTLEMENT_TAKE];
const FIELD_TAKES = ['attack-alerts/local/field1.wav'];

const bank: SoundBank = {
  staticGroups: [
    { name: 'Magic Horn', logicSoundTypes: [60], sfx: [{ file: 'static/horn01.wav', params: [80] }] },
    {
      name: 'Alert Local Settlement',
      logicSoundTypes: [],
      sfx: SETTLEMENT_TAKES.map((file) => ({ file, params: [SETTLEMENT_ALERT_VOLUME] })),
    },
    {
      name: 'Alert Local Field',
      logicSoundTypes: [],
      sfx: FIELD_TAKES.map((file) => ({ file, params: [FIELD_ALERT_VOLUME] })),
    },
    { name: 'Yawn Man', logicSoundTypes: [35], sfx: [{ file: 'generic/human_yawn m 01.wav', params: [80] }] },
    {
      name: 'Yawn Woman',
      logicSoundTypes: [38],
      sfx: [{ file: 'generic/human_yawn f 01.wav', params: [80] }],
    },
    // The sighs sit only in a murmur group, among its louder lines.
    {
      name: 'Talk Viking Female',
      logicSoundTypes: [],
      sfx: [
        { file: 'humantalk/f1ok01.wav', params: [80] },
        { file: 'generic/human_sigh f 01.wav', params: [SIGH_VOLUME] },
        { file: 'generic/human_sigh f 02.wav', params: [SIGH_VOLUME] },
        { file: 'generic/human_gasp f 01.wav', params: [SIGH_VOLUME] },
        { file: 'generic/human_gasp f 02.wav', params: [SIGH_VOLUME] },
      ],
    },
  ],
  ambient: [],
  jingles: [
    { name: '', musicType: JINGLE_TECHNOLOGY, sfx: [{ file: 'jingles/jingles_technology.wav', params: [] }] },
  ],
  humanVoices: [],
  animalCalls: [],
  attackAlerts: [
    { tribe: LOCAL_TRIBE, front: 'base', group: 'Alert Local Settlement' },
    { tribe: LOCAL_TRIBE, front: 'units', group: 'Alert Local Field' },
    // A nation without takes of its own shouts another's; it names no field pool.
    { tribe: SHARING_TRIBE, front: 'base', group: 'alert local settlement' },
    { tribe: UNBANKED_TRIBE, front: 'base', group: 'Alert Missing' },
  ],
};
const index = buildSoundIndex(bank, [], []);
const bindings = defaultBindings();

const MAN = 1;
const WOMAN = 2;
const CHILD = 3;
const snapshot: WorldSnapshot = {
  tick: 1,
  entities: [
    { id: MAN, components: { Person: {} } },
    { id: WOMAN, components: { Person: {}, Female: {} } },
    { id: CHILD, components: { Person: {}, Age: {} } },
  ],
  events: [],
};

const dbOf = (gain: number): number => 20 * Math.log10(gain);
/** How far under the settlement's call a field attack rings, on top of the pools' authored volumes. */
const FIELD_UNDER_DB = 4;

/** The one alert `desk` rings for an off-screen attack on `front`, heard as `tribe`. */
const alertFor = (tribe: number | undefined, front: AttackReport['front']): OneShot[] => {
  const desk = new AlertDesk();
  desk.reportAttack({ front, at: OFF_SCREEN });
  return desk.take(view, snapshot, index, bindings, 0, tribe);
};

describe('alert and notice sounds', () => {
  it("shouts the local tribe's pool for each front in the alert lane, ducking the world and the music", () => {
    const [call] = alertFor(LOCAL_TRIBE, 'base');
    expect(call?.files).toEqual(SETTLEMENT_TAKES);
    expect(call?.gain).toBe(authoredVolumeGain(SETTLEMENT_ALERT_VOLUME) * ATTACK_ALERT_GAIN.base);
    expect(call?.lane).toEqual({ kind: 'alert', alert: 'baseAttacked' });
    expect(call?.duckWorldDb).toBe(ALERT_DUCK_DB);
    expect(call?.duckMusicDb).toBe(VOICE_MUSIC_DUCK_DB);
    const [field] = alertFor(LOCAL_TRIBE, 'units');
    expect(field?.files).toEqual(FIELD_TAKES);
    expect(field?.lane).toEqual({ kind: 'alert', alert: 'unitsAttacked' });
    expect(field?.gain).toBe(authoredVolumeGain(FIELD_ALERT_VOLUME) * ATTACK_ALERT_GAIN.units);
    expect(dbOf(ATTACK_ALERT_GAIN.base)).toBeCloseTo(0, 0);
    expect(dbOf(ATTACK_ALERT_GAIN.units)).toBeCloseTo(-FIELD_UNDER_DB, 0);
  });

  it('stays silent for a tribe without a row, a front without one, a group the bank lacks, or no seat', () => {
    expect(alertFor(SILENT_TRIBE, 'base')).toEqual([]);
    expect(alertFor(SHARING_TRIBE, 'units')).toEqual([]);
    expect(alertFor(UNBANKED_TRIBE, 'base')).toEqual([]);
    expect(alertFor(undefined, 'base')).toEqual([]);
  });

  it("speaks a notice in the settler's class voice, once per interval through the arbiter, and not for a child", () => {
    expect(noticeVoiceShot(index, bindings, snapshot, 'weary', MAN)?.files).toEqual([
      'generic/human_yawn m 01.wav',
    ]);
    const sigh = noticeVoiceShot(index, bindings, snapshot, 'hungry', WOMAN);
    expect(sigh?.files).toEqual(['generic/human_sigh f 01.wav', 'generic/human_sigh f 02.wav']);
    expect(sigh?.gain).toBe(authoredVolumeGain(SIGH_VOLUME));
    expect(noticeVoiceShot(index, bindings, snapshot, 'weary', CHILD)).toBeNull();
    const desk = new AlertDesk();
    const arbiter = new OneShotArbiter({ playback: { clipLengthS: () => 1 } });
    const speak = (now: number, ...settlers: number[]): OneShot[] => {
      for (const settler of settlers) desk.speak('weary', settler);
      return arbiter.decide(desk.take(view, snapshot, index, bindings, now, LOCAL_TRIBE), now);
    };
    const first = speak(0, MAN, WOMAN);
    expect(first.map((s) => s.lane)).toEqual([{ kind: 'alert', alert: 'weary' }]);
    expect(first[0]?.cooldownS).toBe(NOTICE_CUE_INTERVAL_S);
    expect(speak(NOTICE_CUE_INTERVAL_S - 1, WOMAN)).toEqual([]);
    expect(speak(NOTICE_CUE_INTERVAL_S, WOMAN)).toHaveLength(1);
    // The other notice voice keeps its own interval.
    desk.speak('hungry', WOMAN);
    expect(
      arbiter.decide(
        desk.take(view, snapshot, index, bindings, NOTICE_CUE_INTERVAL_S + 1, LOCAL_TRIBE),
        NOTICE_CUE_INTERVAL_S + 1,
      ),
    ).toHaveLength(1);
  });

  it('rings a card once per message type per interval through the ledger, and a burst of types once', async () => {
    const ctx = new FakeContext();
    const driver = new SoundDriver(index, bindings, {
      createContext: () => ctx as unknown as AudioContext,
      fetchBytes: servingSoundBanks(async () => new ArrayBuffer(1)),
    });
    await driver.resume();
    const HUNGER = '7';
    const IDLE = '8';
    driver.notify('card', HUNGER);
    driver.notify('card', HUNGER);
    driver.notify('card', IDLE); // the pop still sounds: the burst rings once
    await flush();
    expect(ctx.sources).toHaveLength(1);
    ctx.currentTime = NOTICE_CUE_INTERVAL_S - 1;
    driver.notify('card', HUNGER);
    driver.notify('card', IDLE);
    await flush();
    expect(ctx.sources).toHaveLength(2);
    ctx.currentTime = NOTICE_CUE_INTERVAL_S;
    driver.notify('card', HUNGER);
    await flush();
    expect(ctx.sources).toHaveLength(3);
    expect(notificationShot('card', HUNGER)).toMatchObject({
      key: `notify:card:${HUNGER}`,
      cooldownS: NOTICE_CUE_INTERVAL_S,
    });
  });
});

/** Every lane shot is taken to ring this long, so the waiting ones ring a second apart. */
const CLIP_S = 1;

function laneShot(alert: 'baseAttacked' | 'unitsAttacked' | 'hungry'): OneShot {
  return { files: [`${alert}.wav`], gain: 1, pan: 0, key: alert, lane: { kind: 'alert', alert } };
}

describe('notice cadence', () => {
  /** When a notice key offered every second rings: 20 s apart at first, then 40, then a minute apart. */
  const RELAXING_RINGS = [0, 20, 60, 120, 180];
  const QUIET_SPELL_S = 3 * JINGLE_COOLDOWN_MAX_S;

  function ringTimes(offer: (now: number) => readonly OneShot[], from: number, until: number): number[] {
    const rang: number[] = [];
    for (let now = from; now <= until; now++) if (offer(now).length > 0) rang.push(now);
    return rang;
  }

  it('relaxes a notice voice that keeps firing, and rings it at its interval again after a quiet spell', () => {
    const arbiter = new OneShotArbiter({ playback: { clipLengthS: () => CLIP_S } });
    const yawn = (now: number): OneShot[] => {
      const shot = noticeVoiceShot(index, bindings, snapshot, 'weary', MAN);
      return arbiter.decide(shot === null ? [] : [shot], now);
    };
    const last = RELAXING_RINGS.at(-1) ?? 0;
    expect(ringTimes(yawn, 0, last)).toEqual(RELAXING_RINGS);
    const back = last + QUIET_SPELL_S;
    expect(ringTimes(yawn, back, back + NOTICE_CUE_INTERVAL_S)).toEqual([back, back + NOTICE_CUE_INTERVAL_S]);
  });
});

describe('alert lane ladder', () => {
  it('rings a death the moment it happens, over an alert or a sigh still holding the lane', () => {
    const arbiter = new OneShotArbiter({ playback: { clipLengthS: () => CLIP_S } });
    const death: OneShot = {
      files: ['jingles/death.wav'],
      gain: 1,
      pan: 0,
      key: 'died',
      lane: { kind: 'jingle', musicType: JINGLE_DEATH },
    };
    expect(IMMEDIATE_JINGLES.has(JINGLE_DEATH)).toBe(true);
    expect(arbiter.decide([laneShot('hungry')], 0)).toHaveLength(1);
    expect(arbiter.decide([death], CLIP_S / 2).map((s) => s.key)).toEqual(['died']);
    const later = 10 * JINGLE_COOLDOWN_MAX_S;
    expect(arbiter.decide([laneShot('baseAttacked')], later)).toHaveLength(1);
    expect(arbiter.decide([{ ...death, key: 'died:2' }], later + CLIP_S / 2).map((s) => s.key)).toEqual([
      'died:2',
    ]);
  });
});
