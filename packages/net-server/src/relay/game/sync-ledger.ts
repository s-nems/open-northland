import { SYNC_DOMAINS, type WireDigest } from '@open-northland/net-protocol';
import type { SyncDomain } from '@open-northland/sim';

export interface DigestReport {
  readonly token: string;
  readonly nick: string;
  /** When this client last connected, then its order of joining; the earlier wins a tie. */
  readonly connectedSince: number;
  readonly joinOrder: number;
  readonly digest: WireDigest;
  readonly observer?: boolean;
}

export interface OutOfSync {
  readonly token: string;
  readonly domains: readonly SyncDomain[];
  readonly digest: WireDigest;
}

/** One compared tick: who the others are measured against, and who diverged from it. */
export interface Verdict {
  readonly tick: number;
  readonly reference: DigestReport;
  readonly outOfSync: readonly OutOfSync[];
}

/**
 * Digests per tick from every client, judged once every client in sync has passed the tick: the
 * majority digest is the reference, a tie goes to the longest-connected client, and a late report is
 * judged against the reference the tick already settled on.
 */
export class SyncLedger {
  private readonly pending = new Map<number, DigestReport[]>();
  /** The keys of `pending` in ascending order from `head` on; entries before `head` are settled. */
  private order: number[] = [];
  private head = 0;
  private readonly references = new Map<number, DigestReport>();
  private earliestReference = Number.POSITIVE_INFINITY;

  /** Record one client's digest. Judged at once against a settled tick, otherwise held; a client
   *  reporting a held tick again speaks for a newer world, and its earlier word is dropped. */
  report(tick: number, entry: DigestReport): Verdict | null {
    const reference = this.references.get(tick);
    if (reference !== undefined) {
      const { token, digest } = entry;
      const domains = differing(reference.digest, digest);
      return domains.length === 0 ? null : { tick, reference, outOfSync: [{ token, domains, digest }] };
    }
    const reports = this.pending.get(tick);
    if (reports === undefined) {
      this.pending.set(tick, [entry]);
      this.order.splice(this.insertionIndex(tick), 0, tick);
      return null;
    }
    const held = reports.findIndex((report) => report.token === entry.token);
    if (held === -1) reports.push(entry);
    else reports[held] = entry;
    return null;
  }

  /**
   * Settle every held tick up to `passed`, the last tick every client in sync has acknowledged or
   * been moved past, from the reports of `synced` alone; a tick none of them reported is dropped.
   * A minority at an earlier tick cannot influence later verdicts in the same batch.
   */
  settle(passed: number, synced: ReadonlySet<string>): Verdict[] {
    const verdicts: Verdict[] = [];
    const eligible = new Set(synced);
    for (; this.head < this.order.length; this.head++) {
      const tick = this.order[this.head];
      if (tick === undefined || tick > passed) break;
      const reports = (this.pending.get(tick) ?? []).filter((report) => eligible.has(report.token));
      this.pending.delete(tick);
      if (reports.length === 0) continue;
      const verdict = judge(tick, reports);
      this.references.set(tick, verdict.reference);
      this.earliestReference = Math.min(this.earliestReference, tick);
      for (const { token } of verdict.outOfSync) eligible.delete(token);
      if (verdict.outOfSync.length > 0) verdicts.push(verdict);
    }
    if (this.head * 2 >= this.order.length) this.compact();
    return verdicts;
  }

  /** Drop a client's held reports: it is out of sync and will report again from a snapshot. */
  forget(token: string): void {
    for (const [tick, reports] of this.pending) {
      const kept = reports.filter((report) => report.token !== token);
      if (kept.length === 0) this.pending.delete(tick);
      else this.pending.set(tick, kept);
    }
    this.compact();
  }

  /** Where `tick` belongs in the held order; a new tick almost always lands at the end. */
  private insertionIndex(tick: number): number {
    let low = this.head;
    let high = this.order.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((this.order[middle] ?? tick) < tick) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** Drop the settled front and any tick no longer held. */
  private compact(): void {
    this.order = this.order.slice(this.head).filter((tick) => this.pending.has(tick));
    this.head = 0;
  }

  /** Forget references before `tick`, once no client can report a tick below it. */
  pruneBefore(tick: number): void {
    if (tick <= this.earliestReference) return;
    this.earliestReference = Number.POSITIVE_INFINITY;
    for (const settled of this.references.keys()) {
      if (settled < tick) this.references.delete(settled);
      else this.earliestReference = Math.min(this.earliestReference, settled);
    }
  }
}

function judge(tick: number, reports: readonly DigestReport[]): Verdict {
  const groups = new Map<string, DigestReport[]>();
  const players = reports.filter((report) => report.observer !== true);
  for (const report of players.length > 0 ? players : reports) {
    const key = SYNC_DOMAINS.map((domain) => report.digest[domain]).join(',');
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [report]);
    else group.push(report);
  }
  let majority: DigestReport[] = [];
  for (const group of groups.values()) {
    if (group.length > majority.length) majority = group;
    else if (group.length === majority.length && seniority(earliest(group), earliest(majority)) < 0) {
      majority = group;
    }
  }
  const reference = earliest(majority);
  const outOfSync = reports
    .map(({ token, digest }) => ({ token, domains: differing(reference.digest, digest), digest }))
    .filter(({ domains }) => domains.length > 0);
  return { tick, reference, outOfSync };
}

function earliest(group: readonly DigestReport[]): DigestReport {
  return group.reduce((best, report) => (seniority(report, best) < 0 ? report : best));
}

/** Negative when `a` has been connected longer than `b`. */
function seniority(a: DigestReport, b: DigestReport): number {
  return a.connectedSince - b.connectedSince || a.joinOrder - b.joinOrder;
}

function differing(reference: WireDigest, other: WireDigest): SyncDomain[] {
  return SYNC_DOMAINS.filter((domain) => reference[domain] !== other[domain]);
}
