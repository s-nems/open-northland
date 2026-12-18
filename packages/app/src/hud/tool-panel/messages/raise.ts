import {
  type DiplomacyState,
  entityById,
  nodeOfPosition,
  type Paper,
  type WorkerRefusalReason,
  type WorldSnapshot,
} from '@open-northland/sim';
import {
  type ChildOrderWait,
  isSilenced,
  num,
  positionOf,
  type SnapshotEntity,
} from '@open-northland/world/game/snapshot/index';
import { idleNoteType } from './idle-reasons.js';
import type { MessageText, MessageTextParts, NamedSettler } from './text.js';
import {
  type IdleReason,
  type MessageSubject,
  type PendingMessage,
  type StoreSharingChange,
  USER_MESSAGE_TYPE,
  type UserMessageType,
} from './types.js';

/** How a source names what it saw; the strings and catalogs stay outside the sources. */
export interface MessageNaming {
  /** A person's display name, the trade label shown after it (null for no label) and its sex. */
  settler(e: SnapshotEntity, snapshot: WorldSnapshot): NamedSettler;
  /** A building's type name, a wall's or a road's generic name, or a generic stand-in for a type the
   *  catalog does not know. */
  building(e: SnapshotEntity): string;
  /** A vehicle's type name, or a generic stand-in for a type the catalog does not know. */
  vehicle(e: SnapshotEntity): string;
  /** A seat's name, for the messages whose subject is a player rather than an entity. */
  player(player: number): string;
  /** A diplomatic stance in the player's language, for the rows that report one. */
  stance(state: DiplomacyState): string;
  /** A paper's name, for the note about finding one. */
  paper(paper: Paper): string;
  /** A job's, good's or house's name, or undefined when no catalog names it. */
  technology(kind: 'job' | 'good' | 'house', typeId: number): string | undefined;
  text(type: UserMessageType, parts: MessageTextParts): MessageText;
}

/** A raised message with its text deferred, so a repeat the feed rejects never names anyone. */
export interface RaisedMessage {
  readonly pending: PendingMessage;
  readonly compose: () => MessageText;
  /** Set on a repeat that carries fresh facts: the note it repeats takes them, and the text they word. */
  readonly updatesStanding?: true;
}

/** Original behavior: a settler a script silenced (behaviour bit 4) raises no note about itself; a death
 *  note names no live subject, so it still raises. */
export function aboutSilencedSettler(raised: RaisedMessage, snapshot: WorldSnapshot): boolean {
  const subject = raised.pending.subject;
  if (subject?.kind !== 'settler') return false;
  const e = entityById(snapshot, subject.entity);
  return e !== undefined && isSilenced(e);
}

/** The node `e` stands on at `tick`, the snapshot's tick, where its message points. */
export function nodeOf(e: SnapshotEntity, tick: number): PendingMessage['at'] {
  const pos = positionOf(e, tick);
  return pos === undefined ? null : nodeOfPosition(pos.x, pos.y);
}

function jobTypeOf(e: SnapshotEntity): number | null {
  return num((e.components.Settler as { jobType?: unknown } | undefined)?.jobType) ?? null;
}

/** The note about an idle worker for `reason`: the reason picks its type ({@link idleNoteType}) but is
 *  otherwise not part of its identity. */
export function idleNotePending(e: SnapshotEntity, reason: IdleReason | null, tick: number): PendingMessage {
  return {
    type: idleNoteType(reason),
    subject: { kind: 'settler', entity: e.id },
    at: nodeOf(e, tick),
    about: null,
    goodType: reason?.goodTypes[0] ?? null,
    technologies: null,
    jobType: jobTypeOf(e),
    idle: reason,
  };
}

/** Collects one pass's messages, one per (type, subject) however often the pass meets the pair. */
export class MessageRaiser {
  readonly out: RaisedMessage[] = [];
  private readonly seen = new Set<string>();

  constructor(
    private readonly snapshot: WorldSnapshot,
    private readonly naming: MessageNaming,
  ) {}

  /** The node `e` stands on as this pass's snapshot holds it, where a message about it points. */
  nodeOf(e: SnapshotEntity): PendingMessage['at'] {
    return nodeOf(e, this.snapshot.tick);
  }

  settler(type: UserMessageType, e: SnapshotEntity, goodType: number | null = null): void {
    const subject: MessageSubject = { kind: 'settler', entity: e.id };
    this.raise(
      `${type}|settler:${e.id}`,
      {
        type,
        subject,
        at: this.nodeOf(e),
        about: null,
        goodType,
        technologies: null,
        jobType: jobTypeOf(e),
      },
      () => {
        const named = this.naming.settler(e, this.snapshot);
        return this.naming.text(type, {
          subjectName: named.name,
          jobLabel: named.jobLabel,
          female: named.female,
          goodName: goodType === null ? null : (this.naming.technology('good', goodType) ?? null),
          stanceName: null,
        });
      },
    );
  }

  trained(type: UserMessageType, e: SnapshotEntity, course: 'barracks' | 'school', jobType: number): void {
    const subject: MessageSubject = { kind: 'settler', entity: e.id };
    this.raise(
      `${type}|settler:${e.id}`,
      { type, subject, at: this.nodeOf(e), about: null, goodType: null, technologies: null, jobType },
      () => {
        // The note names the trade the course taught, so the name goes without the one it had.
        const named = this.naming.settler(e, this.snapshot);
        return this.naming.text(type, {
          subjectName: named.name,
          jobLabel: null,
          female: named.female,
          goodName: null,
          stanceName: null,
          training: { course, profession: this.naming.technology('job', jobType) ?? '' },
        });
      },
    );
  }

  /**
   * A worker order `building` refused `e` for `reason`, about trade `jobType` (null when none). One note per
   * building and reason in a pass: a group order refused alike names its first member.
   */
  refusedWorker(
    e: SnapshotEntity,
    building: SnapshotEntity,
    reason: WorkerRefusalReason,
    jobType: number | null,
  ): void {
    const type = USER_MESSAGE_TYPE.workerRefused;
    this.raise(
      `${type}|building:${building.id}|${reason}`,
      {
        type,
        subject: { kind: 'settler', entity: e.id },
        at: this.nodeOf(e),
        about: null,
        goodType: null,
        technologies: null,
        jobType,
        refusal: { building: building.id, reason },
      },
      () => {
        const named = this.naming.settler(e, this.snapshot);
        return this.naming.text(type, {
          subjectName: named.name,
          jobLabel: named.jobLabel,
          female: named.female,
          goodName: null,
          stanceName: null,
          refusal: {
            reason,
            building: this.naming.building(building),
            profession: jobType === null ? '' : (this.naming.technology('job', jobType) ?? ''),
          },
        });
      },
    );
  }

  /** A worker idle for `reason`; a repeat with another reason of the same type rewords the standing note. */
  idle(e: SnapshotEntity, reason: IdleReason | null): void {
    const type = idleNoteType(reason);
    this.raise(
      `${type}|settler:${e.id}`,
      idleNotePending(e, reason, this.snapshot.tick),
      () => {
        const named = this.naming.settler(e, this.snapshot);
        // Every good the reason is about, as the settler panel lists them; a nameless one is left out.
        const goods = (reason?.goodTypes ?? []).flatMap((good) => this.naming.technology('good', good) ?? []);
        return this.naming.text(type, {
          subjectName: named.name,
          jobLabel: named.jobLabel,
          female: named.female,
          goodName: goods.length === 0 ? null : goods.join(', '),
          stanceName: null,
          idle: reason,
        });
      },
      true,
    );
  }

  /** A woman's child order held by `wait`, naming `partner`, her husband, where the reason is his. */
  family(e: SnapshotEntity, wait: ChildOrderWait, partner: SnapshotEntity | undefined): void {
    const type = USER_MESSAGE_TYPE.familyBlocked;
    this.raise(
      `${type}|settler:${e.id}`,
      {
        type,
        subject: { kind: 'settler', entity: e.id },
        at: this.nodeOf(e),
        about: null,
        goodType: null,
        technologies: null,
        jobType: jobTypeOf(e),
        familyWait: wait,
      },
      () => {
        const named = this.naming.settler(e, this.snapshot);
        return this.naming.text(type, {
          subjectName: named.name,
          jobLabel: named.jobLabel,
          female: named.female,
          goodName: null,
          stanceName: null,
          family: {
            wait,
            partner: partner === undefined ? null : this.naming.settler(partner, this.snapshot),
          },
        });
      },
    );
  }

  building(type: UserMessageType, e: SnapshotEntity): void {
    const subject: MessageSubject = { kind: 'building', entity: e.id };
    this.raise(
      `${type}|building:${e.id}`,
      { type, subject, at: this.nodeOf(e), about: null, goodType: null, technologies: null, jobType: null },
      () =>
        this.naming.text(type, {
          subjectName: this.naming.building(e),
          jobLabel: null,
          goodName: null,
          stanceName: null,
        }),
    );
  }

  /** `building`, a storehouse, opened to or closed for `other` as `change` tells it. */
  storeSharing(building: SnapshotEntity, other: number, change: StoreSharingChange): void {
    const type = USER_MESSAGE_TYPE.storeSharing;
    this.raise(
      `${type}|building:${building.id}|${other}:${change}`,
      {
        type,
        subject: { kind: 'building', entity: building.id },
        at: this.nodeOf(building),
        about: null,
        goodType: null,
        technologies: null,
        jobType: null,
        sharing: { other, change },
      },
      () =>
        this.naming.text(type, {
          subjectName: this.naming.player(other),
          jobLabel: null,
          goodName: null,
          stanceName: null,
          sharing: { change, building: this.naming.building(building) },
        }),
    );
  }

  vehicle(type: UserMessageType, e: SnapshotEntity): void {
    const subject: MessageSubject = { kind: 'vehicle', entity: e.id };
    this.raise(
      `${type}|vehicle:${e.id}`,
      { type, subject, at: this.nodeOf(e), about: null, goodType: null, technologies: null, jobType: null },
      () =>
        this.naming.text(type, {
          subjectName: this.naming.vehicle(e),
          jobLabel: null,
          goodName: null,
          stanceName: null,
        }),
    );
  }

  /** A message the caller keys itself, for one without a live subject to key on. */
  raise(key: string, pending: PendingMessage, compose: () => MessageText, updatesStanding = false): void {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.push(updatesStanding ? { pending, compose, updatesStanding } : { pending, compose });
  }
}
