import { professionDefForJob } from '@open-northland/content/catalog/professions';
import { bcp47Tag, formatMessage, messages, professionLabel } from '@open-northland/i18n';
import type { SpriteSheet } from '@open-northland/render';
import {
  type EntitySnapshot,
  entityById,
  type FogView,
  type HalfCellNode,
  type Paper,
  type SimEvent,
  type systems,
  TICKS_PER_SECOND,
  type WorldSnapshot,
} from '@open-northland/sim';
import { diplomacyStanceText } from '@open-northland/world/game/names';
import {
  houseOf,
  isFemale,
  isPalisade,
  isRoadSite,
  num,
  peaceHoldsUntilTickOf,
  type SnapshotEntity,
} from '@open-northland/world/game/snapshot/index';
import type { ViewerSeat } from '@open-northland/world/game/viewer-seat';
import type { BuildingThumbs } from '@open-northland/world-view/art/building-thumb';
import { playerLabel } from '../../dom/diplomacy-window/model.js';
import { createNoticeArt, noticeTint } from '../../dom/notices/art.js';
import {
  createNoticeColumn,
  type NoticeCardView,
  type NoticeMemberView,
  type NoticeStackView,
} from '../../dom/notices/column.js';
import type { FigureFrames } from '../../figures/figure-frames.js';
import type { PanelContext } from '../context.js';
import type { AssistantReminderSeam } from './assistant-reminders.js';
import { type NoticeBuildingLooks, noticeThumb } from './cards.js';
import { type MessageFeedState, type ShownNote, shownNote, takeRaised } from './feed.js';
import { FightAreas, shownFightAt } from './fight-areas.js';
import { type NoticeFigureSlot, NoticeFigures } from './figures.js';
import { createDiplomacyMessageSource, type MetSeat } from './from-diplomacy.js';
import { type BuildingTrades, messagesFromEvents, type VehicleSiteTest } from './from-events.js';
import { createSnapshotMessageSource, SNAPSHOT_SWEEP_INTERVAL_TICKS } from './from-snapshot.js';
import { galleryMessages, galleryStackMessages, type NoticeGallery } from './gallery.js';
import {
  groupBreakdown,
  groupMixesLines,
  groupNotes,
  MIN_STACK_MEMBERS,
  type NoticeGroup,
} from './groups.js';
import { NotedSettlers } from './noted-settlers.js';
import { peaceMinutesLeft, peaceNote } from './peace.js';
import { aboutSilencedSettler, type MessageNaming, type RaisedMessage } from './raise.js';
import { isSubjectGone, NoteRetirement } from './retire.js';
import { createSeatFeeds } from './seat-feeds.js';
import { clearSettingsRestart, settingsRestartNote } from './settings-restart.js';
import { sightingOf } from './sighting.js';
import type { SiteSeam } from './site-shortages.js';
import { composeMessageText, fightSummary } from './text.js';
import { tradeRefusedNote } from './trade-refused.js';
import type { NoticeFilter, PendingMessage, UserMessage } from './types.js';
import type { WorkshopSeam } from './workshop-stalls.js';

export type { ShownNote } from './feed.js';
export type { MetSeat } from './from-diplomacy.js';
export { NOTICE_GALLERY_DEBUG_FLAG, type NoticeGallery } from './gallery.js';
export type { SiteSeam } from './site-shortages.js';
export type { NoticeFilter } from './types.js';
export type { WorkshopSeam } from './workshop-stalls.js';

/** A note this young slides in as it arrives; an older one (a restored feed) simply stands. */
const FRESH_NOTE_TICKS = 2 * TICKS_PER_SECOND;
/** The building body's canvas box on a note (design px): the thumbnail's content height at rest;
 *  `object-fit: contain` fits it to whatever the padding leaves. */
const NOTICE_THUMB_BOX_PX = 40;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const TICKS_PER_MINUTE = SECONDS_PER_MINUTE * TICKS_PER_SECOND;

/** Where a note's press centres the view: the subject while it lives, else the spot it was raised at. */
export interface MessageTarget {
  readonly entity: number | null;
  readonly at: HalfCellNode | null;
}

export interface MessageCenterDeps {
  readonly ctx: PanelContext;
  readonly settlerName: (entity: SnapshotEntity) => string;
  /** The DOM plane the column mounts on. */
  readonly plane: HTMLElement;
  /** Design px the column keeps clear above the plane's bottom edge, for the minimap. */
  readonly bottomInset: number | (() => number);
  /** The sheet the cards' settler figures draw from; absent, the thumbnails stay clear. */
  readonly sheet?: SpriteSheet | undefined;
  /** That sheet's recoloured-frame cache, one for every figure painter of the panel. */
  readonly figureFrames: FigureFrames;
  /** Paints a finished building's body on its note, as the construction window pictures it; absent,
   *  the note shows the house glyph. */
  readonly buildingThumbs?: BuildingThumbs | undefined;
  readonly playerColourOf?: ((player: number) => number) | undefined;
  /** Only the viewer seat's messages become notes. A spectator switching seats gets that seat's notes
   *  from the switch on, over what it dismissed on an earlier visit; watching the whole map, none. */
  readonly viewer: ViewerSeat;
  /** A building type's menu label, which names a building in its note. */
  readonly buildingLabel: (typeId: number) => string | undefined;
  /** A vehicle type's name, which leads its refused-order notes. */
  readonly vehicleLabel: (typeId: number) => string | undefined;
  /** A paper's display name, for the note about finding one. */
  readonly paperLabel: (paper: Paper) => string;
  /** A discoverable's name, or undefined when no catalog names it; such an entry is left out. */
  readonly technologyName: (kind: 'job' | 'good' | 'house', typeId: number) => string | undefined;
  /** The trades a construction-menu building employs, which pick the building an unlock note pictures. */
  readonly buildingTrades: BuildingTrades;
  /** The vehicle build sites, which an unlock note lists as vehicles; absent, none are. */
  readonly isVehicleSite?: VehicleSiteTest | undefined;
  /** The seat's workshops and the sim's diagnosis of their workers; absent, no stall note is raised. */
  readonly prayerNeeds?: ReadonlySet<number> | undefined;
  readonly workshops?: WorkshopSeam | undefined;
  /** The sim's read of the seat's building sites' supply; absent, no shortage note is raised. */
  readonly sites?: SiteSeam | undefined;
  /** The content's jobs, which say who seated in a vehicle loads it. */
  readonly jobs?: systems.JobRows | undefined;
  /** The viewer seat's assistant; absent, no reminder of a switch that is off is raised. */
  readonly assistant?: AssistantReminderSeam | undefined;
  /** Whether each settings-filtered notice still raises, read as its event lands; absent, all raise.
   *  A held-out kind raises no note, so its sound does not play either. */
  readonly noticeFilter?: NoticeFilter | undefined;
  /** Open the assistant window, where a reminder's press leads. */
  readonly onOpenAssistant?: (() => void) | undefined;
  readonly playerLabel: (player: number) => string | null;
  /** The seats this player has met, as the diplomacy roster lists them; a first contact and a seat that
   *  changed its stance toward this one each become a note. Read once per tick. */
  readonly metSeats: () => readonly MetSeat[];
  /** The viewer's fog, which bounds where a note about another seat points; null with fog off or the
   *  whole map in view. */
  readonly fogView: () => FogView | null;
  readonly onSelect: (target: MessageTarget) => void;
  /** An attack note just shown as a new card, at its hit: the minimap's alarm follows the column. */
  readonly onAttackShown?: ((at: HalfCellNode) => void) | undefined;
  /** Every note the column shows that a frame raised, new or repeated; the notices' sounds follow it. */
  readonly onNoteShown?: ((note: ShownNote) => void) | undefined;
  readonly initial?: MessageFeedState | undefined;
  /** Set, raises one note of every type on the seat's own actors once a sweep (the `notices` debug flag). */
  readonly gallery?: NoticeGallery | undefined;
}

/** The message centre: the feed and the notification column that shows it. */
export interface MessageCenter {
  /** Per frame: raise this frame's events and a due snapshot sweep as notes, retire the stale ones,
   *  redraw what changed and paint the figures; `alpha` is the frame's inter-tick fraction, as the map
   *  draws with. */
  present(
    snapshot: WorldSnapshot,
    events: readonly SimEvent[],
    departed: readonly EntitySnapshot[],
    alpha: number,
  ): void;
  /** Raise, on the next presented frame, the note that the settings named by `labels` take effect when
   *  the map starts again. It takes the place of an earlier such note, shown or dismissed; no labels
   *  only drops that note. */
  noteSettingsRestart(labels: readonly string[]): void;
  /** Raise, on the next presented frame, the note that a trader's route refused a house of `player` at
   *  `at` because the two tribes are not friends both ways. */
  noteTradeRefused(player: number, at: HalfCellNode | null): void;
  /** The settlers the displayed notes are about, as of the last presented frame: the same set until
   *  that may have changed. */
  notedSettlers(): ReadonlySet<number>;
  /** The shown feed as plain data, the shape a centre takes as its `initial` feed. */
  state(): MessageFeedState;
  dispose(): void;
}

function makeNaming(deps: MessageCenterDeps): MessageNaming {
  return {
    settler: (e: SnapshotEntity) => {
      const s = e.components.Settler as { tribe?: unknown; jobType?: unknown } | undefined;
      const jobType = num(s?.jobType);
      const young = e.components.Age !== undefined;
      const female = isFemale(e);
      const name = deps.settlerName(e);
      // The original appends the trade for a grown man with one; women and children go by name alone.
      const def = young || female ? undefined : professionDefForJob(jobType);
      return { name, jobLabel: def === undefined ? null : professionLabel(def.key), female };
    },
    building: (e) => {
      const unnamed = messages().userMessages.unnamed;
      if (isPalisade(e)) return unnamed.wall;
      if (isRoadSite(e)) return unnamed.road;
      const typeId = num((e.components.Building as { buildingType?: unknown } | undefined)?.buildingType);
      const label = typeId === undefined ? undefined : deps.buildingLabel(typeId);
      return label ?? unnamed.building;
    },
    vehicle: (e) => {
      const typeId = num((e.components.Vehicle as { vehicleType?: unknown } | undefined)?.vehicleType);
      const label = typeId === undefined ? undefined : deps.vehicleLabel(typeId);
      return label ?? messages().userMessages.unnamed.vehicle;
    },
    // The numbered fallback keeps a note about a nameless seat from losing its subject.
    player: (player) => playerLabel(deps.ctx.uiString, player, deps.playerLabel(player)),
    stance: (state) => diplomacyStanceText(deps.ctx.uiString, state),
    paper: deps.paperLabel,
    technology: deps.technologyName,
    text: (type, parts) => composeMessageText(type, parts, messages().userMessages),
  };
}

function buildingLooksIn(snapshot: WorldSnapshot, thumbs: BuildingThumbs | undefined): NoticeBuildingLooks {
  return {
    of: (entity) => {
      const e = entityById(snapshot, entity);
      return e === undefined ? undefined : houseOf(e)?.look;
    },
    unlocked: (typeId, settler) => {
      const s = entityById(snapshot, settler)?.components.Settler as { tribe?: unknown } | undefined;
      const tribe = num(s?.tribe);
      return tribe === undefined ? undefined : thumbs?.lookOf(typeId, tribe);
    },
  };
}

function vehicleOnMapIn(snapshot: WorldSnapshot): (entity: number) => boolean {
  return (entity) => entityById(snapshot, entity)?.components.Position !== undefined;
}

/** How long ago a note was raised, as a row shows it: now, in minutes, then in hours. */
function ageLabel(ticks: number): string {
  const copy = messages().hud.notices;
  const minutes = Math.floor(ticks / TICKS_PER_MINUTE);
  if (minutes < 1) return copy.ageNow;
  if (minutes < MINUTES_PER_HOUR) return formatMessage(copy.ageMinutes, { count: minutes });
  return formatMessage(copy.ageHours, { count: Math.floor(minutes / MINUTES_PER_HOUR) });
}

/** The tick a note raised at `raised` changes its age label after `now`: the next minute, past an hour
 *  the next hour. */
function nextAgeChange(raised: number, now: number): number {
  const minutes = Math.floor((now - raised) / TICKS_PER_MINUTE);
  const step = minutes < MINUTES_PER_HOUR ? 1 : MINUTES_PER_HOUR;
  return raised + (Math.floor(minutes / step) + 1) * step * TICKS_PER_MINUTE;
}

function cardOf(m: UserMessage, snapshot: WorldSnapshot, thumbs: BuildingThumbs | undefined): NoticeCardView {
  return {
    id: m.id,
    level: m.priority,
    short: m.text.short,
    full: m.text.full,
    thumb: noticeThumb(m, buildingLooksIn(snapshot, thumbs), vehicleOnMapIn(snapshot)),
    canGo: m.subject !== null || m.at !== null || m.assistantSwitch !== undefined,
    fresh: snapshot.tick - m.tick < FRESH_NOTE_TICKS,
  };
}

export function createMessageCenter(deps: MessageCenterDeps): MessageCenter {
  const { ctx } = deps;
  const feeds = createSeatFeeds(deps.viewer.seat(), deps.initial);
  const naming = makeNaming(deps);
  const snapshotSourceOf = (seat: number | null) =>
    seat === null
      ? null
      : createSnapshotMessageSource(seat, deps.workshops, deps.sites, deps.prayerNeeds, deps.assistant);
  let snapshotSource = snapshotSourceOf(feeds.seat);
  let diplomacySource = createDiplomacyMessageSource(deps.metSeats);
  let fights = FightAreas.adopt(deps.initial);
  // Keyed by note id, so it starts over with every feed it serves.
  let retirement = new NoteRetirement(
    fights,
    snapshotSource?.stalls,
    snapshotSource?.shortages,
    snapshotSource?.idleReasons,
    deps.prayerNeeds,
    snapshotSource?.assistantSwitches,
    deps.jobs,
  );
  // The tick of the last presented snapshot, which a dismissal is stamped with.
  let presentedTick = 0;
  const select = (m: UserMessage): void => deps.onSelect({ entity: m.subject?.entity ?? null, at: m.at });
  // The stack listed in the column, the stacks last shown by key (a card's dismissal takes the members
  // it showed), each listed note's subject name, named once, and the tick a listed row's age next reads
  // differently.
  let openKey: string | null = null;
  let shownGroups = new Map<string, NoticeGroup>();
  const subjectNames = new Map<number, string>();
  let ageChangeTick = Number.POSITIVE_INFINITY;
  /** Who a row is about: the subject's name, kept once named; a fight's strikers and hits; else the
   *  note's whole message, which a revised note changes. */
  const rowLabel = (m: UserMessage, snapshot: WorldSnapshot): string => {
    const known = subjectNames.get(m.id);
    if (known !== undefined) return known;
    const e = m.subject === null ? undefined : entityById(snapshot, m.subject.entity);
    if (e !== undefined && m.subject !== null) {
      const { kind } = m.subject;
      const name =
        kind === 'settler'
          ? naming.settler(e, snapshot).name
          : kind === 'building'
            ? naming.building(e)
            : naming.vehicle(e);
      subjectNames.set(m.id, name);
      return name;
    }
    if (m.fight !== undefined) {
      const { buildings, walls, settlers, vehicles, seats, wild } = m.fight;
      const enemies = seats.map((seat) => naming.player(seat));
      return fightSummary({ buildings, walls, settlers, vehicles, enemies, wild }, messages().userMessages);
    }
    return m.text.full;
  };
  const membersOf = (group: NoticeGroup, snapshot: WorldSnapshot): NoticeMemberView[] => {
    const mixed = groupMixesLines(group);
    const listed = new Set(group.members.map((m) => m.id));
    for (const id of subjectNames.keys()) if (!listed.has(id)) subjectNames.delete(id);
    return group.members.map((m) => {
      ageChangeTick = Math.min(ageChangeTick, nextAgeChange(m.tick, snapshot.tick));
      const card = cardOf(m, snapshot, deps.buildingThumbs);
      return {
        id: m.id,
        level: m.priority,
        label: rowLabel(m, snapshot),
        detail: mixed ? m.text.short : '',
        age: ageLabel(snapshot.tick - m.tick),
        full: card.full,
        thumb: card.thumb,
        canGo: card.canGo,
      };
    });
  };
  const stackOf = (group: NoticeGroup, snapshot: WorldSnapshot): NoticeStackView => {
    const [first] = group.members;
    if (first === undefined) throw new Error('message centre: an empty notice group');
    const count = group.members.length;
    const stacked = count >= MIN_STACK_MEMBERS;
    return {
      key: group.key,
      lead: {
        ...cardOf(first, snapshot, deps.buildingThumbs),
        fresh: snapshot.tick - group.newest.tick < FRESH_NOTE_TICKS,
      },
      count,
      breakdown: stacked ? groupBreakdown(group, messages().hud.notices, bcp47Tag()) : '',
      members: stacked && group.key === openKey ? membersOf(group, snapshot) : null,
    };
  };
  const art = createNoticeArt();
  const column = createNoticeColumn({
    plane: deps.plane,
    bottomInset: deps.bottomInset,
    paintBuilding: (image, look) => deps.buildingThumbs?.paint(image, look, NOTICE_THUMB_BOX_PX) === true,
    paintGlyph: (image, glyph, seat, onFail) =>
      art?.paint(image, glyph, noticeTint(seat, deps.playerColourOf), onFail) === true,
    onLevel: (level) => {
      ctx.cue('confirm');
      feeds.current.setLevel(level);
    },
    onGo: (id) => {
      const m = feeds.current.find(id);
      if (m === undefined) return;
      ctx.cue('confirm');
      if (m.assistantSwitch !== undefined) deps.onOpenAssistant?.();
      else select(m);
    },
    onDismiss: (id) => {
      ctx.cue('confirm');
      feeds.current.remove(id, presentedTick);
    },
    // Member by member, so each stays dismissed only while its own cause lasts.
    onDismissGroup: (key) => {
      const group = shownGroups.get(key);
      if (group === undefined) return;
      ctx.cue('confirm');
      feeds.current.removeMany(new Set(group.members.map((m) => m.id)), presentedTick);
    },
    onOpen: (key, source) => {
      if (source === 'press') ctx.cue('confirm');
      openKey = key;
      renderedVersion = -1;
    },
    onDismissAll: () => {
      ctx.cue('confirm');
      feeds.current.removeAll(presentedTick);
    },
  });
  const figures = new NoticeFigures(deps.sheet, deps.figureFrames, deps.playerColourOf);
  const unpictured = (slot: NoticeFigureSlot): void => column.unpicture(slot.canvas);
  const noted = new NotedSettlers();
  let previous: WorldSnapshot | null = null;
  let renderedVersion = -1;
  // A spectator over the whole map has nobody's notes to list; one that is nobody's (a setting that
  // needs a restart) still shows.
  const showColumn = (): void => column.setShown(feeds.seat !== null || feeds.current.displayed().length > 0);
  showColumn();
  // The sources start over with the seat, since the idle streaks and the met seats they remember are
  // the last seat's; so do the names and the open stack, since every feed counts its note ids from one.
  const switchSeat = (seat: number | null): void => {
    if (!feeds.switchTo(seat)) return;
    snapshotSource = snapshotSourceOf(seat);
    diplomacySource = createDiplomacyMessageSource(deps.metSeats);
    fights = FightAreas.adopt(feeds.current.state());
    retirement = new NoteRetirement(
      fights,
      snapshotSource?.stalls,
      snapshotSource?.shortages,
      snapshotSource?.idleReasons,
      deps.prayerNeeds,
      snapshotSource?.assistantSwitches,
      deps.jobs,
    );
    openKey = null;
    subjectNames.clear();
    previous = null;
    renderedVersion = -1;
  };
  const take = (raised: RaisedMessage, tick: number): void => {
    const feed = feeds.current;
    const outcome = takeRaised(feed, raised, tick);
    const fightAt = shownFightAt(feed, raised.pending, outcome);
    if (fightAt !== null) deps.onAttackShown?.(fightAt);
    if (deps.onNoteShown === undefined) return;
    const shown = shownNote(feed, raised.pending, outcome);
    if (shown !== null) deps.onNoteShown(shown);
  };
  const dismissed = (pending: PendingMessage): boolean => feeds.current.dismissed(pending);
  // Raised by the next frame, stamped with its presented tick, whether or not a tick ran since: the
  // settings are usually closed over a paused game.
  let restartLabels: readonly string[] | null = null;
  let tradeRefusals: { readonly player: number; readonly at: HalfCellNode | null }[] = [];
  // The peace the match holds is told once, on the first frame a seat watches.
  let peaceAnnounced = false;
  const raiseSettingsRestart = (labels: readonly string[], tick: number): void => {
    clearSettingsRestart(feeds.current, tick);
    if (labels.length > 0) take(settingsRestartNote(labels, naming), tick);
  };
  let lastGalleryTick: number | null = null;
  const galleryDue = (tick: number): boolean => {
    if (lastGalleryTick !== null && tick - lastGalleryTick < SNAPSHOT_SWEEP_INTERVAL_TICKS) return false;
    lastGalleryTick = tick;
    return true;
  };

  return {
    present: (snapshot, events, departed, alpha): void => {
      const seat = deps.viewer.seat();
      if (seat !== feeds.seat) switchSeat(seat);
      presentedTick = snapshot.tick;
      // The same snapshot object means no tick ran, so nothing was raised and nothing aged.
      if (snapshot !== previous) {
        const sighting = (player: number) => sightingOf(snapshot, player, deps.fogView(), departed);
        if (seat !== null && events.length > 0) {
          for (const raised of messagesFromEvents(
            events,
            snapshot,
            departed,
            seat,
            naming,
            deps.buildingTrades,
            fights,
            deps.isVehicleSite,
            sighting,
            deps.noticeFilter,
          )) {
            if (!aboutSilencedSettler(raised, snapshot)) take(raised, snapshot.tick);
          }
        }
        for (const raised of snapshotSource?.sweep(snapshot, naming, dismissed) ?? []) {
          if (!aboutSilencedSettler(raised, snapshot)) take(raised, snapshot.tick);
        }
        if (seat !== null) {
          for (const raised of diplomacySource.poll(naming, sighting)) take(raised, snapshot.tick);
        }
        if (seat !== null && deps.gallery !== undefined && galleryDue(snapshot.tick)) {
          for (const raised of galleryMessages(
            snapshot,
            seat,
            naming,
            deps.metSeats(),
            deps.gallery,
            deps.buildingTrades,
          )) {
            feeds.current.add(raised.pending, snapshot.tick, raised.compose, true);
          }
          for (const raised of galleryStackMessages(snapshot, seat, naming)) {
            feeds.current.add(raised.pending, snapshot.tick, raised.compose, true);
          }
        }
        // The gallery's notes have no cause in the sim to check against, so they stand until dismissed or
        // their subject is gone; retiring them would bring each back a sweep later as a new card.
        if (deps.gallery === undefined) {
          feeds.current.expire(snapshot.tick, (m) => retirement.isOver(m, snapshot));
          retirement.endPass();
        } else feeds.current.expire(snapshot.tick, (m) => isSubjectGone(m, snapshot), true);
        previous = snapshot;
      }
      if (!peaceAnnounced && seat !== null) {
        peaceAnnounced = true;
        const endsAt = peaceHoldsUntilTickOf(snapshot);
        if (endsAt !== null) take(peaceNote(peaceMinutesLeft(endsAt, snapshot.tick), naming), snapshot.tick);
      }
      if (restartLabels !== null) {
        raiseSettingsRestart(restartLabels, snapshot.tick);
        restartLabels = null;
      }
      for (const refusal of tradeRefusals)
        take(tradeRefusedNote(refusal.player, refusal.at, naming), snapshot.tick);
      tradeRefusals = [];
      noted.update(feeds.current, snapshot, fights, snapshotSource?.stalls ?? null);
      showColumn();
      if (
        feeds.current.version() !== renderedVersion ||
        (openKey !== null && snapshot.tick >= ageChangeTick)
      ) {
        renderedVersion = feeds.current.version();
        ageChangeTick = Number.POSITIVE_INFINITY;
        const groups = groupNotes(feeds.current.displayed());
        shownGroups = new Map(groups.map((group) => [group.key, group]));
        if ((shownGroups.get(openKey ?? '')?.members.length ?? 0) < MIN_STACK_MEMBERS) openKey = null;
        column.render(
          groups.map((group) => stackOf(group, snapshot)),
          feeds.current.tally(),
          feeds.current.level(),
          openKey,
        );
      }
      // The figures are asked for every frame and repainted when their picture changes, so they move as
      // the map's settlers do and stay part of the card. A paused sim holds the tick and their frame.
      const { slots, box } = column.figures();
      figures.render(snapshot, slots, box, snapshot.tick, alpha, unpictured);
    },
    noteSettingsRestart: (labels): void => {
      restartLabels = labels;
    },
    noteTradeRefused: (player, at): void => {
      tradeRefusals.push({ player, at });
    },
    notedSettlers: () => noted.ids(),
    state: () => feeds.current.state(),
    dispose: (): void => {
      column.dispose();
    },
  };
}
