import { AsyncLocalStorage } from 'node:async_hooks';

/** A deliverable a conversion could not make: the stage that owns it, what it is, and why. */
export interface MissingDeliverable {
  readonly stage: string;
  readonly subject: string;
  readonly reason: string;
}

/**
 * What one conversion left out. A missing deliverable makes the output incomplete; a note is a warning
 * that changes nothing the output ships, such as an overlay kept out or a fallback that serves the same.
 */
export interface ConversionReport {
  readonly missing: readonly MissingDeliverable[];
  readonly notes: readonly string[];
}

interface Collecting {
  readonly missing: MissingDeliverable[];
  readonly notes: string[];
}

/** The report of the conversion running in this async context; the stages record into it without
 *  threading it through every signature. */
const current = new AsyncLocalStorage<Collecting>();

/** Run `convert` and return its result with what it reported, however deep in its stages. */
export async function collectReport<T>(
  convert: () => Promise<T>,
): Promise<{ readonly result: T; readonly report: ConversionReport }> {
  const report: Collecting = { missing: [], notes: [] };
  const result = await current.run(report, convert);
  return { result, report };
}

/** Whether the conversion made every deliverable. */
export function isComplete(report: ConversionReport): boolean {
  return report.missing.length === 0;
}

/** Record a deliverable the run skipped, logged as `[pipeline] <stage>: skipped <subject>: <reason>`. */
export function reportMissing(stage: string, subject: string, reason: string): void {
  console.warn(`[pipeline] ${stage}: skipped ${subject}: ${reason}`);
  current.getStore()?.missing.push({ stage, subject, reason });
}

/** Record a warning that leaves the output whole, logged as `[pipeline] <message>`. */
export function reportNote(message: string): void {
  console.warn(`[pipeline] ${message}`);
  current.getStore()?.notes.push(message);
}
