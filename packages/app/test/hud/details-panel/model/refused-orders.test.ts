// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { isDisabled, TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { isVehicle } from '@open-northland/world/game/snapshot/index';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  buildUnitPanelModel,
  type PalisadePanelModel,
  type SignpostPanelModel,
  type UnitPanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import { refuseOrders } from '../../../../src/hud/details-panel/model/refused-orders.js';
import { createBuildingPanel } from '../../../../src/hud/dom/building-panel/view.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';
import { createGroupPanel } from '../../../../src/hud/dom/group-panel/view.js';
import { createPalisadePanel } from '../../../../src/hud/dom/palisade-panel.js';
import { createSettlerPanel } from '../../../../src/hud/dom/settler-panel/view.js';
import { warmModel } from '../../../../src/hud/dom/settler-panel/warm-model.js';
import { createSignpostPanel } from '../../../../src/hud/dom/signpost-panel.js';
import { createTradeWindow } from '../../../../src/hud/dom/trade-window/window.js';
import { createVehiclePanel } from '../../../../src/hud/dom/vehicle-panel/view.js';
import { warmVehicleModel } from '../../../../src/hud/dom/vehicle-panel/warm-model.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { groupPanelScene } from '../../../../src/scenes/interface/group-panel.js';
import type { SceneDefinition } from '../../../../src/scenes/types.js';
import { vehicleDockFleetScene } from '../../../../src/scenes/vehicles/vehicle-dock-fleet.js';
import { ctxOf } from '../../../support/sandbox.js';

const REASON = 'No more orders';
const GOODS = ['wood', 'stone', 'iron'];
const ALLY = 1;

/** What a panel's controls ask for that is no order: the view, the selection, a window, a local name. */
const NO_ORDER = new Set([
  'centre',
  'centreNode',
  'clearSelection',
  'close',
  'closeOrders',
  'knowledge',
  'rename',
  'residentsFor',
  'select',
  'selectGroup',
  'selectOnly',
  'show',
  'toggleFollow',
]);

const CLOSES = new Set([messages().hud.shell.close, messages().hud.settlerPanel.close]);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  document.elementFromPoint = () => null;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Every panel on one plane, over actions that only note the orders they are asked for. */
function mountPanels() {
  const orders: string[] = [];
  const actions = new Proxy(
    {},
    {
      get: (_target, name) => () => {
        if (!NO_ORDER.has(String(name))) orders.push(String(name));
      },
    },
  );
  const plane = document.createElement('div');
  document.body.append(plane);
  const deps = {
    plane,
    actions,
    building: actions,
    vehicle: actions,
    windows: actions,
    icons: () => {},
    tooltip: { show: () => {}, hide: () => {} },
    hoverCard: { show: () => {}, hide: () => {}, showing: () => null, dispose: () => {} },
    highlights: { mark: () => () => {} },
    uiString: () => undefined,
    keyLabel: () => '',
    residents: () => [],
    buildingPeers: () => [],
    vehiclePeers: () => [],
    buildingHover: () => null,
    settlerHover: () => null,
    mayChangeProfession: () => true,
    armedPick: () => null,
    followed: () => null,
    dockArmed: () => false,
    reach: () => 1,
    now: () => 0,
    cue: () => {},
    close: () => {},
    mode: () => orders.push('gateMode'),
    demolish: () => orders.push('demolish'),
    cancelRoadSite: () => orders.push('cancelRoadSite'),
  } as unknown as Parameters<typeof createVehiclePanel>[0] &
    Parameters<typeof createBuildingPanel>[0] &
    Parameters<typeof createGroupPanel>[0] &
    Parameters<typeof createPalisadePanel>[0] &
    Parameters<typeof createSignpostPanel>[0];
  const tradeWindow = createTradeWindow(deps);
  const panels = [
    createSettlerPanel({ ...deps, tradeWindow }),
    createVehiclePanel({ ...deps, tradeWindow }),
    createBuildingPanel(deps),
    createGroupPanel(deps),
    createPalisadePanel(deps),
    createSignpostPanel(deps),
  ];
  return {
    show(model: UnitPanelModel): void {
      for (const panel of panels) panel.update(model);
      if (model.kind === 'settler') tradeWindow.open(model);
    },
    /** Press every control on screen; the ones that asked for an order. */
    press(): HTMLElement[] {
      const giving: HTMLElement[] = [];
      for (const control of plane.querySelectorAll('button')) {
        if (!onScreen(control)) continue;
        orders.length = 0;
        control.click();
        if (orders.length > 0) giving.push(control);
      }
      return giving;
    },
  };
}

/** Shown, and neither a tab nor a close, whose press would put the other controls away. */
const onScreen = (control: Element): boolean =>
  control.isConnected &&
  control.closest('[hidden], .on-medallion--void, [role="tablist"]') === null &&
  !CLOSES.has(control.getAttribute('aria-label') ?? '');

function groupOf(scene: SceneDefinition): UnitPanelModel {
  const sim = createSceneSim(scene);
  sim.step();
  const snapshot = structuredClone(sim.snapshot());
  const ids: number[] = [];
  for (const entity of snapshot.entities) {
    const vehicle = entity.components.Vehicle as { moored?: boolean } | undefined;
    if (vehicle !== undefined) vehicle.moored = true;
    if (isVehicle(entity) || (scene === groupPanelScene && entity.components.Settler !== undefined))
      ids.push(entity.id);
  }
  return buildUnitPanelModel(snapshot, new Set(ids), ctxOf(sim));
}

function building(finished: boolean): UnitPanelModel {
  const warm = warmBuildingModel(GOODS);
  if (warm.orders?.upgrade == null) throw new Error('warm building has no upgrade');
  return {
    ...warm,
    construction: finished ? null : warm.construction,
    orders: {
      ...warm.orders,
      cancelUpgrade: !finished,
      upgrade: { ...warm.orders.upgrade, control: true },
      rally: { set: false },
    },
    sharing: {
      building: warm.entityId,
      player: 0,
      partners: [{ player: ALLY, name: '', colour: '', shared: false }],
    },
  };
}

const gate: PalisadePanelModel = {
  kind: 'palisade',
  entityId: 1,
  health: null,
  builtPct: 100,
  gateOpen: true,
  gateMode: 'open',
  stone: false,
  foundation: false,
  foreign: false,
  underConstruction: false,
  roadSite: false,
  siteStatus: null,
};
const signpost: SignpostPanelModel = {
  kind: 'signpost',
  entityId: 1,
  postCount: 1,
  stock: [],
  canDemolish: true,
};

it.each<[string, () => UnitPanelModel]>([
  ['settler', () => warmModel(GOODS)],
  ['vehicle', () => warmVehicleModel(GOODS)],
  ['finished building', () => building(true)],
  ['building site', () => building(false)],
  ['group of people and vehicles', () => groupOf(groupPanelScene)],
  ['group of ships', () => groupOf(vehicleDockFleetScene)],
  ['gate', () => gate],
  ['signpost', () => signpost],
])('fades every order control of a %s with the reason, and none gives an order', (_name, modelOf) => {
  const model = modelOf();
  const panels = mountPanels();
  panels.show(model);
  const giving = panels.press();
  expect(giving.length).toBeGreaterThan(0);

  panels.show(refuseOrders(model, REASON));
  const stillLive = giving.filter(
    (control) =>
      onScreen(control) &&
      !(isDisabled(control) && control.getAttribute(TIP_ATTRIBUTE)?.includes(REASON) === true),
  );
  expect(stillLive.map((control) => control.outerHTML)).toEqual([]);
  expect(panels.press().map((control) => control.outerHTML)).toEqual([]);
});
