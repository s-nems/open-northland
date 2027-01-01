import type { UiCue } from '@open-northland/audio';
import { postPlayedJob } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { projectNode } from '@open-northland/render';
import {
  type Entity,
  entityById,
  type PlayerCommand,
  systems,
  type UnlockStatus,
  type WorldSnapshot,
} from '@open-northland/sim';
import { createHudConfirm } from '@open-northland/ui/confirm';
import { type KeybindingAction, keyDisplayLabel } from '@open-northland/ui/keybindings';
import { clientToCanvas } from '@open-northland/ui/layout/geometry';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { isRenamable, namedSettlerOf } from '@open-northland/world/game/character-names/index';
import { petNames } from '@open-northland/world/game/character-names/pet-names';
import { nodeOfId } from '@open-northland/world/game/node-id';
import {
  postFlagTradeOf,
  type SnapshotEntity,
  settlerIdentityOf,
} from '@open-northland/world/game/snapshot/index';
import { discoveryProgressOf, technologyReason } from '@open-northland/world/game/technology';
import { createGoodIconPainter } from '@open-northland/world-view/art/good-art';
import { screenScale } from '@open-northland/world-view/camera/index';
import { nodeBounds } from '@open-northland/world-view/picking';
import type { ActionOrderId } from '../../../hud/action-ring/index.js';
import {
  createUnitPanel,
  type PortraitBox,
  type UnitPanel,
  type UnitPanelModelContext,
} from '../../../hud/details-panel/index.js';
import {
  createProductionModelCache,
  type SettlerProductionModel,
} from '../../../hud/details-panel/model/settler-work.js';
import { createBuildingPanel } from '../../../hud/dom/building-panel/view.js';
import { createGroupPanel } from '../../../hud/dom/group-panel/view.js';
import { createHoverCard } from '../../../hud/dom/hover-card.js';
import { createPalisadePanel } from '../../../hud/dom/palisade-panel.js';
import type { ClientRect } from '../../../hud/dom/portrait-hole.js';
import { createSettlerPanel } from '../../../hud/dom/settler-panel/view.js';
import { createSignpostPanel } from '../../../hud/dom/signpost-panel.js';
import { createTradeOfferWindow, type TradeOfferWindow } from '../../../hud/dom/trade-offer-window/window.js';
import { createTradeWindow, type HousePortrait } from '../../../hud/dom/trade-window/window.js';
import { createVehiclePanel } from '../../../hud/dom/vehicle-panel/view.js';
import { LiveFigures } from '../../../hud/figures/live-figures.js';
import { type BuildingHoverContext, buildingHoverModel } from '../../../hud/hover-card/building.js';
import type { BuildingHoverModel, SettlerHoverModel } from '../../../hud/hover-card/model.js';
import { settlerHoverModel } from '../../../hud/hover-card/settler.js';
import { createReplaceableMount } from '../../../hud/replaceable-mount.js';
import { entityAnchor, memoBySnapshot } from '../../projections/index.js';
import {
  mountSettlerActions,
  orderRecipients,
  type SettlerActions,
  selectionCentre,
} from '../action-ring/index.js';
import type { AnsweredOrders } from '../orders/answered.js';
import { ownedOrder } from '../orders/owned.js';
import { professionGates } from '../orders/profession-gates.js';
import type { PickMode } from '../pick-mode.js';
import type { UnitSelection } from '../selection.js';
import type { UnitControlsOptions } from '../types.js';
import { buildingPanelActions, buildingPeers } from './building.js';
import type { EquipPickController } from './equip-picker.js';
import { groupPanelActions } from './group.js';
import { createPendingTradeMarks } from './pending-trade-marks.js';
import { claimOncePerTask } from './pointer-claim.js';
import { type SettlerContractCommands, settlerPanelActions } from './settler.js';
import { armedVehiclePick, vehiclePanelActions, vehiclePeersOf } from './vehicle.js';

const NO_SELECTION: ReadonlySet<number> = new Set();
const NO_FIGURES: ReadonlySet<number> = new Set();
const NO_CANVASES: ReadonlySet<HTMLCanvasElement> = new Set();
/** Goods the warm-up paints icons of, enough to fill every icon slot of the warm model. */
const WARM_GOOD_ICONS = 12;
/** An unanswered technology read refuses, as every unanswered rule does. */
const UNANSWERED_STATUS: UnlockStatus = {
  allowed: false,
  enabled: false,
  enablingJobs: [],
  requiredJobs: [],
  requiredGoods: [],
};

type GateMode = Extract<PlayerCommand, { kind: 'setPalisadeGateMode' }>['mode'];

interface MountedUnitChrome {
  readonly actions: SettlerActions;
  dispose(): void;
}

export interface UnitChromeCallbacks {
  readonly onOrderLimit: () => void;
  readonly assignWorkplace: (id: number) => void;
  readonly assignHome: (id: number) => void;
  readonly attachTradeHouse: (id: number) => void;
  readonly pinTradeShip: (id: number) => void;
  readonly selectEntity: (id: number) => void;
  /** Arm a pick for a vehicle panel control, and read which one waits for its target. */
  readonly armPick: (mode: PickMode) => void;
  readonly armedPick: () => PickMode | null;
  /** Replace the selection with these entities; none clears it. */
  readonly selectGroup: (ids: readonly number[]) => void;
  /** `queued` is a Shift press, which lines a need order or a sweep up behind each settler's current one. */
  readonly ringCommand: (id: ActionOrderId, targets: readonly number[], queued?: boolean) => boolean;
  /** The GUI click of a button that selects or opens something, and the one of an order. */
  readonly cue: (cue: UiCue) => void;
  readonly orderCue: (cue: UiCue) => void;
  /** Runs a click's order once the host answered it, never after the controls are gone. */
  readonly answered: AnsweredOrders;
}

export interface UnitChromeHandle {
  /** The content and sim reads every details panel's model is built from. */
  readonly modelContext: UnitPanelModelContext;
  panel(): UnitPanel;
  actions(): SettlerActions;
  /** The live cutouts' boxes on the canvas: the selection panel's, then the trade window's houses while
   *  it is open. */
  portraits(): readonly PortraitBox[];
  /** True over any details panel or the trade window. */
  claimsPointer(clientX: number, clientY: number): boolean;
  /** The upgrade key: raise the shown building's tier; false when no building is shown or it refuses. */
  upgradeBuilding(): boolean;
  /** The priority key: toggle the shown site's build priority; false when no site of the seat is shown. */
  prioritizeSite(): boolean;
  /** The alarm key on the shown building; false when no building with an alarm is shown. */
  buildingAlarm(): boolean;
  /** Escape: close the trade window or the vehicle hold's picker; false when neither was open. */
  closeWindow(): boolean;
  windowOpen(): boolean;
  /** Once a frame: the trade window follows the plane and yields to a beam window, and the vehicle
   *  panel lights its armed order. */
  refreshWindows(): void;
  /** Once a frame: the shown building's or vehicle's wells draw their people as the map does. */
  presentFigures(snapshot: WorldSnapshot, alpha: number): void;
  /** The selected unit the HUD points at (a hovered group well), whose ring the map lights. */
  focusedIds(): ReadonlySet<number>;
  /** Show the selection on the panel, or nothing while the HUD is hidden. */
  renderPanel(snapshot: WorldSnapshot): void;
  setHudHidden(hidden: boolean): void;
  setUiScale(uiscale: number): Promise<void>;
  dispose(): void;
}

/** Own the scale-baked details panel and action ring around the stable unit-input controller. */
export async function createUnitChrome(
  opts: UnitControlsOptions,
  selection: UnitSelection,
  equipPicker: EquipPickController | null,
  callbacks: UnitChromeCallbacks,
): Promise<UnitChromeHandle> {
  // A command from the panels or the ring skips the panel throttle: its effect shows once it lands, and a
  // trade mark at once.
  const pendingTrade = createPendingTradeMarks();
  const enqueue = (command: PlayerCommand): boolean => {
    opts.enqueue(command);
    if (opts.ordersRefusal() !== null || opts.ordersWait?.() === true) return false;
    const tick = opts.snapshot().tick;
    pendingTrade.record(command, tick);
    panel.commanded(tick);
    return true;
  };
  const panelOpts = { snapshot: opts.snapshot, viewer: opts.viewer, content: opts.content, enqueue };
  // The settler panel's commands: `setProductionCount` is the sim's, while a rename is the player's
  // own and stays on this client, where no other seat's screen can be made to show it.
  const rename = (id: number, name: string): void => {
    const ent = entityById(opts.snapshot(), id);
    if (ent === undefined || !isRenamable(ent)) return;
    if (petNames().set(namedSettlerOf(ent), name) === 'refused') {
      diag.warn('hud', `refused the name ${JSON.stringify(name)} for settler ${id}`);
      return;
    }
    // No snapshot follows a rename, and a paused game sends none: the panel shows the name now.
    panel.render(opts.snapshot(), panelIds());
  };
  const contract: SettlerContractCommands = {
    rename,
    setProductionCount: (id, goodType, count) =>
      enqueue({ kind: 'setProductionCount', entity: id as Entity, goodType, count }),
  };

  // Approximation: centring uses a building's base, so a tall house sits above the midpoint.
  const centre = (id: number): void => {
    // A jump would read as the player's own move and end the follow that already centres them.
    if (opts.viewFollow.followed() === id) return;
    const at = entityAnchor(opts.snapshot(), id, opts.elevation);
    if (at !== null) opts.centerOn(at.x, at.y);
  };
  const nodeWidth = nodeBounds(opts.mapSize).width;
  const centreNode = (node: number): void => {
    const { hx, hy } = nodeOfId(node, nodeWidth);
    const at = projectNode(opts.elevation, hx, hy);
    opts.centerOn(at.x, at.y);
  };
  const keyLabel = (action: KeybindingAction): string => {
    const binding = opts.bindings[action];
    return binding === null ? messages().mainMenu.settings.bindingUnassigned : keyDisplayLabel(binding);
  };
  // Its own card: the world hover hides the plane's shared one every frame the cursor is over the HUD.
  const icons = createGoodIconPainter(opts.domHud.pack, opts.content);
  const hoverCard = createHoverCard({
    plane: opts.domHud.plane,
    scale: opts.domHud.scale,
    icons,
    uiString: opts.domHud.uiString,
  });
  const hoverContext: BuildingHoverContext = {
    buildings: opts.content.buildings,
    goods: opts.content.goods,
    viewer: opts.viewer,
    seatNameOf: opts.seatNameOf,
    diplomacyStance: opts.diplomacyStance,
    playerColourOf: opts.playerColourOf,
  };
  /** One card model per house, snapshot and viewer seat: a move over a link then only repositions the
   *  card, and a spectator's seat switch reads the houses anew. */
  const hoverModels = memoBySnapshot(
    () => new Map<number, BuildingHoverModel | null>(),
    () => opts.viewer.version(),
  );
  const buildingHover = (id: number): BuildingHoverModel | null => {
    const snapshot = opts.snapshot();
    const models = hoverModels(snapshot);
    const known = models.get(id);
    if (known !== undefined) return known;
    const model = buildingHoverModel(snapshot, id, hoverContext);
    models.set(id, model);
    return model;
  };
  /** One person's card per snapshot, viewer seat and landed panel answer, as the world hover reads it. */
  const settlerHoverModels = memoBySnapshot(
    () => new Map<number, SettlerHoverModel | null>(),
    () => opts.viewer.version() + (opts.panelAnswersVersion?.() ?? 0),
  );
  const settlerHover = (id: number): SettlerHoverModel | null => {
    const snapshot = opts.snapshot();
    const models = settlerHoverModels(snapshot);
    const known = models.get(id);
    if (known !== undefined) return known;
    const model = settlerHoverModel(snapshot, id, { ...modelContext, ...hoverContext });
    models.set(id, model);
    return model;
  };
  // Its own chip: the frame loop hides the ground tooltip whenever the pointer is over the HUD, which is
  // exactly where this one must stay shown.
  const panelChip = createTooltip();
  /** The hotkey's and the ring's gate on "change profession", for one person. */
  const mayChangeProfession = (id: number): boolean =>
    orderRecipients(opts.content, opts.snapshot(), [id], 'changeProfession').length > 0;
  const settlerActions = settlerPanelActions(
    panelOpts,
    {
      selectEntity: callbacks.selectEntity,
      selectGroup: callbacks.selectGroup,
      centre,
      centreNode,
      toggleFollow: opts.viewFollow.toggle,
      openOrders: (press) => {
        const edge = tradeWindow.clientRight();
        mounts
          .current()
          .actions.open({ x: press.x, y: press.y, ...(edge === null ? {} : { keepRightOf: edge }) });
      },
      closeOrders: () => mounts.current().actions.close(),
      openProfessions: (id) => {
        if (mayChangeProfession(id)) mounts.current().actions.openProfessions([id]);
      },
      assignWorkplace: callbacks.assignWorkplace,
      assignHome: callbacks.assignHome,
      attachTradeHouse: callbacks.attachTradeHouse,
      pinTradeShip: callbacks.pinTradeShip,
      ringCommand: callbacks.ringCommand,
      cue: callbacks.cue,
      orderCue: callbacks.orderCue,
    },
    contract,
    equipPicker,
  );
  // One trade window for both panels: a trader's own and a trader's cart's Trade open it.
  const tradeWindow = createTradeWindow({
    plane: opts.domHud.plane,
    icons,
    tooltip: panelChip,
    hoverCard,
    buildingHover,
    actions: settlerActions,
    ...(opts.domHud.centralWindows !== undefined ? { centralWindows: opts.domHud.centralWindows } : {}),
  });
  // Mounted once on the plane, which scales as a whole: a HUD scale change remounts only the Pixi parts.
  const panelDeps = {
    uiString: opts.domHud.uiString,
    plane: opts.domHud.plane,
    icons,
    residents: opts.domHud.residents,
    keyLabel,
    hoverCard,
    tooltip: panelChip,
    buildingHover,
    now: () => performance.now(),
    cue: callbacks.cue,
    tradeWindow,
    actions: settlerActions,
    followed: opts.viewFollow.followed,
    mayChangeProfession,
    highlights: opts.domHud.highlights,
  };
  const settlerPanel = createSettlerPanel(panelDeps);
  const vehiclePanel = createVehiclePanel({
    ...panelDeps,
    vehicle: vehiclePanelActions({
      snapshot: opts.snapshot,
      viewer: opts.viewer,
      enqueue,
      arm: callbacks.armPick,
      cue: callbacks.orderCue,
    }),
    vehiclePeers: (vehicle) => vehiclePeersOf(opts.snapshot(), opts.content, vehicle),
    armedPick: (vehicle) => armedVehiclePick(callbacks.armedPick(), vehicle),
  });
  const groupActions = groupPanelActions(panelOpts, {
    onOrderLimit: callbacks.onOrderLimit,
    selectEntity: callbacks.selectEntity,
    selectGroup: callbacks.selectGroup,
    centre,
    openOrders: (press) => mounts.current().actions.open({ x: press.x, y: press.y }),
    closeOrders: () => mounts.current().actions.close(),
    ringCommand: callbacks.ringCommand,
    arm: callbacks.armPick,
    cue: callbacks.cue,
    orderCue: callbacks.orderCue,
  });
  const groupPanel = createGroupPanel({
    plane: opts.domHud.plane,
    highlights: opts.domHud.highlights,
    actions: groupActions,
    icons,
    tooltip: panelChip,
    keyLabel,
    reach: groupActions.reach,
    dockArmed: (ids) => {
      const mode = callbacks.armedPick();
      return (
        mode?.kind === 'vehicle-dock' &&
        mode.vehicles.length > 0 &&
        mode.vehicles.every((id) => ids.includes(id))
      );
    },
  });
  let tradeOfferWindow: TradeOfferWindow | null = null;
  const buildingPanel = createBuildingPanel({
    plane: opts.domHud.plane,
    icons,
    tooltip: panelChip,
    hoverCard,
    settlerHover,
    actions: settlerActions,
    building: buildingPanelActions({
      snapshot: opts.snapshot,
      content: opts.content,
      viewer: opts.viewer,
      enqueue,
      cue: callbacks.orderCue,
      selectGroup: callbacks.selectGroup,
      armRallyPoint: (building) => callbacks.armPick({ kind: 'rally-point', building }),
      confirm: createHudConfirm(opts.domHud.plane),
    }),
    windows: {
      residentsFor: (jobType) => opts.domHud.centralWindows?.residentsFor(jobType),
      knowledge: (typeId) => opts.domHud.centralWindows?.knowledge(typeId),
      tradeOffer: (house) => tradeOfferWindow?.open(house),
    },
    keyLabel,
    buildingPeers: (building) => buildingPeers(opts.snapshot(), building),
  });
  const order = ownedOrder(opts.snapshot, opts.viewer, callbacks.orderCue);
  tradeOfferWindow = createTradeOfferWindow({
    plane: opts.domHud.plane,
    icons,
    tooltip: panelChip,
    actions: settlerActions,
    model: () => buildingPanel.shownModel(),
    ...(opts.domHud.centralWindows !== undefined ? { centralWindows: opts.domHud.centralWindows } : {}),
    onOpen: () => {
      if (tradeWindow.isOpen()) tradeWindow.dismiss();
    },
  });
  const palisadePanel = createPalisadePanel({
    plane: opts.domHud.plane,
    tooltip: panelChip,
    close: () => settlerActions.clearSelection(),
    mode: order((id, mode: GateMode) =>
      enqueue({ kind: 'setPalisadeGateMode', palisade: id as Entity, mode }),
    ),
    demolish: order((id) => enqueue({ kind: 'demolishPalisade', palisade: id as Entity })),
    cancelRoadSite: order((id) => enqueue({ kind: 'cancelRoadSite', roadSite: id as Entity })),
  });
  const signpostPanel = createSignpostPanel({
    plane: opts.domHud.plane,
    icons,
    tooltip: panelChip,
    close: () => callbacks.selectGroup([]),
    demolish: order((id) => enqueue({ kind: 'demolishSignpost', signpost: id as Entity })),
  });
  const figures = opts.domHud.figures;
  const wellFigures =
    figures === undefined ? null : new LiveFigures(figures.sheet, figures.frames, opts.playerColourOf);
  const canvasRect = (client: ClientRect): PortraitBox['rect'] => {
    const scale = screenScale(opts.canvas, opts.app.renderer.resolution);
    const { left, top, width, height } = client;
    const from = clientToCanvas(scale, left, top);
    const to = clientToCanvas(scale, left + width, top + height);
    return { x: from.x, y: from.y, w: to.x - from.x, h: to.y - from.y };
  };
  /** The canvas box of the DOM portrait, converted once per measured client box and subject. */
  let portraitMemo: { client: ClientRect; box: PortraitBox } | null = null;
  const domPortrait = (): PortraitBox | null => {
    const shown = settlerPanel.portrait() ?? vehiclePanel.portrait() ?? buildingPanel.portrait();
    if (shown === null) return null;
    const inside = 'inside' in shown ? shown.inside : undefined;
    const aboard = 'aboard' in shown ? shown.aboard : undefined;
    if (
      portraitMemo?.client !== shown.rect ||
      portraitMemo.box.entityRef !== shown.entityRef ||
      portraitMemo.box.kind !== shown.kind ||
      portraitMemo.box.inside !== inside ||
      portraitMemo.box.aboard !== aboard
    ) {
      portraitMemo = {
        client: shown.rect,
        box: {
          entityRef: shown.entityRef,
          kind: shown.kind,
          ...(inside === undefined ? {} : { inside }),
          ...(aboard === undefined ? {} : { aboard }),
          rect: canvasRect(shown.rect),
        },
      };
    }
    return portraitMemo.box;
  };
  /** The trade window's house portraits on the canvas, converted once per list the window measured. */
  let housesMemo: { client: readonly HousePortrait[]; boxes: readonly PortraitBox[] } | null = null;
  const housePortraits = (): readonly PortraitBox[] => {
    const shown = tradeWindow.portraits();
    if (housesMemo?.client !== shown) {
      housesMemo = {
        client: shown,
        boxes: shown.map((house) => ({
          entityRef: house.entityRef,
          kind: 'building',
          rect: canvasRect(house.rect),
        })),
      };
    }
    return housesMemo.boxes;
  };
  /** Every portrait of the frame, the selection's first; the same list while its boxes are the same. */
  let portraitsMemo: {
    selected: PortraitBox | null;
    houses: readonly PortraitBox[];
    list: readonly PortraitBox[];
  } | null = null;
  const portraits = (): readonly PortraitBox[] => {
    const selected = domPortrait();
    const houses = housePortraits();
    if (portraitsMemo?.selected !== selected || portraitsMemo.houses !== houses) {
      portraitsMemo = { selected, houses, list: selected === null ? houses : [selected, ...houses] };
    }
    return portraitsMemo.list;
  };

  const traderView = opts.traderView;
  // What each worker is set to make, cached per settler the way the residents panel reads its workers;
  // the cache needs this context, so it stands behind the context's own seam.
  let productionCache:
    | ((snapshot: WorldSnapshot, ent: SnapshotEntity) => SettlerProductionModel | null)
    | undefined;
  const modelContext: UnitPanelModelContext = {
    viewer: opts.viewer,
    technologyReason:
      opts.technologyStatus === undefined
        ? undefined
        : (snapshot, kind, typeId, tribe, player) =>
            technologyReason(
              opts.content,
              opts.technologyStatus?.(kind, typeId, tribe, player) ?? UNANSWERED_STATUS,
              player === undefined ? undefined : discoveryProgressOf(opts.content, snapshot, player, tribe),
            ),
    goodAllowed: (good, tribe, player) =>
      opts.technologyStatus === undefined ||
      opts.technologyStatus('good', good, tribe, player)?.allowed === true,
    buildings: opts.content.buildings,
    houseNation: (house) => systems.houseNationOf(opts.content, house),
    goods: opts.content.goods,
    jobs: opts.content.jobs,
    people: opts.content,
    jobExperience: opts.content.jobExperience,
    tribes: opts.content.tribes,
    animals: opts.content.animals,
    species: opts.content.species,
    ...(opts.standsTo !== undefined ? { standsTo: opts.standsTo } : {}),
    vehicles: opts.content.vehicles,
    weapons: opts.content.weapons,
    armor: opts.content.armor,
    isLivestockWorkplace: (typeId) => systems.isLivestockWorkplaceType(opts.content, typeId),
    usesWorkFlag: (jobType) => systems.jobUsesWorkFlag({ content: opts.content }, jobType),
    gatherGoods: (jobType) => systems.jobGatherGoods({ content: opts.content }, jobType),
    postFlagTrade: (snapshot, ent) => postFlagTradeOf(opts.content, snapshot, ent),
    livestockTribeOfGood: (goodType) => systems.livestockTribeOfGood(opts.content, goodType),
    edibleGoodForm: (goodType) => systems.edibleGoodFormOf(opts.content, goodType),
    isTraderJob: (jobType) => systems.isTraderJob(opts.content, jobType),
    identityOf: (components) => settlerIdentityOf(opts.content, components),
    postJob: (post) => postPlayedJob(opts.content, post),
    fightEffects: (settler, held, experience) =>
      systems.fightExperienceEffects(opts.content, settler, held, experience),
    ...(opts.mapText !== undefined ? { mapText: opts.mapText } : {}),
    ...(opts.signpostReach !== undefined ? { signpostReach: opts.signpostReach } : {}),
    ...(traderView !== undefined
      ? { traderView: (id: number) => pendingTrade.view(id, traderView(id), opts.snapshot().tick) }
      : {}),
    ...(opts.tradeOffersAt !== undefined ? { tradeOffersAt: opts.tradeOffersAt } : {}),
    ...(opts.workStatus !== undefined ? { workStatus: opts.workStatus } : {}),
    productionOf: (snapshot, ent) => productionCache?.(snapshot, ent) ?? null,
    ...(opts.diplomacyStance !== undefined ? { diplomacyStance: opts.diplomacyStance } : {}),
    seatNameOf: opts.seatNameOf,
    ...(opts.storeSharingPartners !== undefined ? { storeSharingPartners: opts.storeSharingPartners } : {}),
  };
  productionCache = createProductionModelCache(modelContext, opts.technologyVersion ?? (() => 0));

  const panel = createUnitPanel({
    ...modelContext,
    screen: () => opts.app.screen,
    ordersRefusal: opts.ordersRefusal,
    ...(opts.panelAnswersVersion !== undefined ? { answersVersion: opts.panelAnswersVersion } : {}),
    onModel: (model) => {
      settlerPanel.update(model);
      vehiclePanel.update(model);
      buildingPanel.update(model);
      tradeOfferWindow?.update(model.kind === 'building' ? model : null);
      groupPanel.update(model);
      palisadePanel.update(model);
      signpostPanel.update(model);
    },
  });

  const mountActions = (uiscale: number): Promise<SettlerActions> =>
    mountSettlerActions({
      uiString: opts.domHud.uiString,
      highlights: opts.domHud.highlights,
      app: opts.app,
      canvas: opts.canvas,
      uiscale,
      selectionCentre: memoBySnapshot(
        (snapshot) => selectionCentre(snapshot, selection.ids()),
        selection.version,
      ),
      professions: opts.professions,
      camera: opts.cameraGestures,
      icons,
      content: opts.content,
      ...professionGates({
        content: opts.content,
        snapshot: opts.snapshot,
        canChooseJob: opts.canChooseJob,
        askCanChooseJob: opts.askCanChooseJob,
        technologyStatus: opts.technologyStatus,
        answered: callbacks.answered,
        onOrderLimit: callbacks.onOrderLimit,
        enqueue,
      }),
      jobAnswersVersion: () => opts.jobChoicesVersion() + (opts.technologyVersion?.() ?? 0),
      onCommand: callbacks.ringCommand,
      ordersRefusal: opts.ordersRefusal,
      cue: callbacks.cue,
      orderCue: callbacks.orderCue,
    });

  const mount = async (uiscale: number): Promise<MountedUnitChrome> => {
    const actions = await mountActions(uiscale);
    return { actions, dispose: () => actions.dispose() };
  };

  let hudHidden = false;
  /** The one-id set the map lights, the same object while the hovered well holds. */
  let focusMemo: ReadonlySet<number> = NO_SELECTION;
  const panelIds = (): ReadonlySet<number> => (hudHidden ? NO_SELECTION : selection.ids());
  // Behind the loading screen: the panels' styles raster once now, not on the first click.
  const warmGoods = opts.content.goods.slice(0, WARM_GOOD_ICONS).map((good) => good.id);
  settlerPanel.warm(warmGoods);
  vehiclePanel.warm(warmGoods);
  buildingPanel.warm(warmGoods);
  groupPanel.warm();
  const mounts = createReplaceableMount(await mount(opts.uiscale ?? 1), mount, (next, previous) => {
    const snapshot = opts.snapshot();
    panel.render(snapshot, panelIds());
    next.actions.restore(previous.actions.state());
    next.actions.update(opts.camera(), snapshot);
  });
  return {
    modelContext,
    panel: () => panel,
    actions: () => mounts.current().actions,
    portraits,
    claimsPointer: claimOncePerTask(
      (x, y) =>
        settlerPanel.claims(x, y) ||
        vehiclePanel.claims(x, y) ||
        buildingPanel.claims(x, y) ||
        groupPanel.claims(x, y) ||
        palisadePanel.claims(x, y) ||
        signpostPanel.claims(x, y) ||
        tradeWindow.claims(x, y) ||
        (tradeOfferWindow?.claims(x, y) ?? false),
    ),
    upgradeBuilding: () => buildingPanel.upgrade(),
    prioritizeSite: () => buildingPanel.prioritize(),
    buildingAlarm: () => buildingPanel.alarm(),
    closeWindow: () => {
      if (tradeOfferWindow?.isOpen() === true) {
        tradeOfferWindow.dismiss();
        return true;
      }
      if (tradeWindow.isOpen()) {
        tradeWindow.dismiss();
        return true;
      }
      return vehiclePanel.closePicker();
    },
    windowOpen: () => tradeWindow.isOpen() || tradeOfferWindow?.isOpen() === true,
    refreshWindows: () => {
      tradeWindow.refresh();
      tradeOfferWindow?.refresh();
      settlerPanel.refresh();
      vehiclePanel.refresh();
      palisadePanel.refreshTip();
      buildingPanel.refresh();
      groupPanel.refresh();
      signpostPanel.refresh();
    },
    presentFigures: (snapshot, alpha) => {
      // One details panel shows at a time; the hidden ones answer no slots.
      const building = buildingPanel.figureSlots();
      const vehicle = building.length > 0 ? building : vehiclePanel.figureSlots();
      const slots = vehicle.length > 0 ? vehicle : groupPanel.figureSlots();
      // Painting no slots drops the tracks, so a panel shown again does not resume an old gait.
      const drawn =
        wellFigures === null ? NO_FIGURES : wellFigures.paint(snapshot, slots, snapshot.tick, alpha);
      buildingPanel.markDrawn(drawn);
      vehiclePanel.markDrawn(drawn);
      groupPanel.markDrawn(drawn, wellFigures?.repainted() ?? NO_CANVASES);
    },
    focusedIds: () => {
      const id = groupPanel.focused();
      if (id === null) return NO_SELECTION;
      if (!focusMemo.has(id)) focusMemo = new Set([id]);
      return focusMemo;
    },
    renderPanel: (snapshot) => panel.render(snapshot, panelIds()),
    setHudHidden: (hidden) => {
      hudHidden = hidden;
      if (hidden) mounts.current().actions.close();
      panel.render(opts.snapshot(), panelIds());
    },
    setUiScale: (uiscale) => {
      settlerPanel.invalidate();
      vehiclePanel.invalidate();
      buildingPanel.invalidate();
      groupPanel.invalidate();
      signpostPanel.invalidate();
      tradeWindow.invalidate();
      tradeOfferWindow?.invalidate();
      return mounts.replace(uiscale);
    },
    dispose: () => {
      mounts.dispose();
      tradeWindow.dispose();
      tradeOfferWindow?.dispose();
      settlerPanel.dispose();
      vehiclePanel.dispose();
      buildingPanel.dispose();
      groupPanel.dispose();
      palisadePanel.dispose();
      signpostPanel.dispose();
      hoverCard.dispose();
      panelChip.destroy();
    },
  };
}
