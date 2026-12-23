import { formatMessage, messages } from '@open-northland/i18n';
import type { SessionDriver } from '@open-northland/lockstep';
import { TICK_MS } from '@open-northland/net-protocol';
import { inputDelayMs, runningSpeed } from '@open-northland/world/session/worker/net-worker-client';
import { describe, expect, it } from 'vitest';
import type { NetClockModel, NetPlayerRow } from '../../../src/hud/network/model.js';
import { speedBarLook } from '../../../src/hud/network/text.js';
import { createNetPanelPreview, stillWhileHeld } from '../../../src/view/net/panel-preview.js';

const REQUESTED_SPEED = 3;
const GOVERNED_SPEED = 2.4;

describe('input delay readout', () => {
  const DELAY_TICKS = 4;
  const REQUESTED = 2;
  const GOVERNED = 0.5;

  it('reads the delay at the governed speed the clock runs at, not the requested one', () => {
    const client = {
      delayTicks: DELAY_TICKS,
      speed: REQUESTED,
      governed: { nick: 'Bartek', speed: GOVERNED, cause: 'load' as const },
    };
    expect(runningSpeed(client)).toBe(GOVERNED);
    expect(inputDelayMs(client)).toBe((DELAY_TICKS * TICK_MS) / GOVERNED);
  });
});

const clockModel = (overrides: Partial<NetClockModel> = {}): NetClockModel => ({
  requestedSpeed: REQUESTED_SPEED,
  runningSpeed: REQUESTED_SPEED,
  paused: false,
  held: false,
  governor: null,
  history: [],
  ...overrides,
});

const panelRow = (nick: string, overrides: Partial<NetPlayerRow> = {}): NetPlayerRow => ({
  nick,
  seat: 1,
  self: false,
  color: null,
  tribe: null,
  status: 'ok',
  pingMs: null,
  delayTicks: null,
  tickCostPct: null,
  behindTicks: 0,
  loadingPercent: null,
  vote: null,
  ...overrides,
});

describe('network panel wording', () => {
  const copy = messages().hud.network;

  it('dims the speed bar at the speed a paced room runs at, and stops it while the room is held', () => {
    // Celina dropped without the relay waiting for her, so the held bar names Bartek alone.
    const players = [
      panelRow('Ania', { self: true }),
      panelRow('Bartek', { status: 'gone' }),
      panelRow('Celina', { status: 'offline' }),
    ];
    expect(speedBarLook(clockModel(), players)).toBeNull();
    expect(
      speedBarLook(
        clockModel({ runningSpeed: GOVERNED_SPEED, governor: { nick: 'Celina', cause: 'lag' } }),
        players,
      ),
    ).toEqual({
      kind: 'slowed',
      title: formatMessage(copy.barGoverned, { speed: '×2,4', requested: '×3', nick: 'Celina' }),
      pressed: 'fast',
    });
    expect(
      speedBarLook(
        clockModel({ runningSpeed: GOVERNED_SPEED, governor: { nick: 'Ania', cause: 'load' } }),
        players,
      ),
    ).toEqual({
      kind: 'slowed',
      title: formatMessage(copy.barGovernedSelf, { speed: '×2,4', requested: '×3' }),
      pressed: 'fast',
    });
    expect(speedBarLook(clockModel({ held: true }), players)).toEqual({
      kind: 'held',
      title: formatMessage(copy.barHeld, { nicks: 'Bartek' }),
    });
  });
});

describe('network panel preview', () => {
  it('stops the scene world while its room is held, so its clock stands while the window says it is held', () => {
    const fed: number[] = [];
    const driver: SessionDriver = {
      paused: false,
      speed: 1,
      droppedTicks: 0,
      maxStepsPerFrame: 1,
      setPaused: () => undefined,
      setSpeed: () => undefined,
      submit: () => undefined,
      captureSave: () => {
        throw new Error('not saved');
      },
      advance: (elapsedMs) => {
        fed.push(elapsedMs);
        return 1;
      },
    };
    const frameMs = 16;
    stillWhileHeld(driver, createNetPanelPreview({ pinned: 'held', now: () => 0 })).advance(frameMs);
    stillWhileHeld(driver, createNetPanelPreview({ pinned: 'ok', now: () => 0 })).advance(frameMs);
    expect(fed).toEqual([0, frameMs]);
  });
});
