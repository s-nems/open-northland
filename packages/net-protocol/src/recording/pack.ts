import type { WireCommand } from '../messages.js';
import { asArray, asRecord, asString } from '../untrusted.js';

/**
 * How a recording keeps the long lists in an order: an army's has a row for each soldier, all alike, and
 * nearly the whole of a recording is such rows. A list whose rows are alike and hold numbers alone goes into
 * a line of its own shape, every number as the difference to the one above it. Its shape is all that counts,
 * so the relay still needs to know nothing of the orders.
 */
export interface PackedList {
  /** The fields of every row, in their order. */
  readonly keys: readonly string[];
  /** Row after row, the first against zeros. */
  readonly rows: readonly number[];
}

/** A command as a line holds it. A field of the command named in `lists` is null in its place. */
export interface PackedCommand extends WireCommand {
  readonly lists?: Readonly<Record<string, PackedList>>;
}

/** A shorter list gains nothing. */
const MIN_PACKED_ROWS = 4;
/** More than any army; it bounds what a short line can unfold to. */
export const MAX_PACKED_ROWS = 16_384;
const MAX_PACKED_KEYS = 8;
const MAX_KEY_LENGTH = 32;
/** The largest number of a packed row either way: no difference of two is out of a float's exact range. */
const MAX_PACKED_NUMBER = 2 ** 40;

export function packCommand({ envelope, sequence }: WireCommand): PackedCommand {
  const lists: [string, PackedList][] = [];
  const fields = Object.entries(envelope.command).map(([name, value]): [string, unknown] => {
    const list = packList(value);
    if (list === null) return [name, value];
    lists.push([name, list]);
    return [name, null];
  });
  if (lists.length === 0) return { envelope, sequence };
  const command = Object.fromEntries(fields) as typeof envelope.command;
  return {
    envelope: { ...envelope, command } as typeof envelope,
    sequence,
    lists: Object.fromEntries(lists),
  };
}

function packList(value: unknown): PackedList | null {
  if (!Array.isArray(value) || value.length < MIN_PACKED_ROWS || value.length > MAX_PACKED_ROWS) return null;
  const keys = isRow(value[0]) ? Object.keys(value[0]) : [];
  if (keys.length === 0 || keys.length > MAX_PACKED_KEYS) return null;
  if (keys.some((key) => key.length > MAX_KEY_LENGTH)) return null;
  const rows: number[] = [];
  const above = keys.map(() => 0);
  for (const row of value) {
    if (!isRow(row)) return null;
    const entries = Object.entries(row);
    if (entries.length !== keys.length) return null;
    for (const [column, [key, number]] of entries.entries()) {
      if (key !== keys[column] || !isPackable(number)) return null;
      rows.push(number - (above[column] ?? 0));
      above[column] = number;
    }
  }
  return { keys, rows };
}

/** The commands of a line with their lists in place again, for the parser of the commands themselves. */
export function unpackCommands(value: unknown, at: string): readonly unknown[] {
  return asArray(value, at).map((entry, i) => {
    const raw = asRecord(entry, `${at}[${i}]`);
    if (raw.lists === undefined) return raw;
    const { lists: packed, ...command } = raw;
    const where = `${at}[${i}].lists`;
    const lists = new Map(Object.entries(asRecord(packed, where)));
    const envelope = asRecord(raw.envelope, `${at}[${i}].envelope`);
    const fields = Object.entries(asRecord(envelope.command, `${at}[${i}].envelope.command`));
    const whole = fields.map(([name, field]): [string, unknown] => {
      const list = lists.get(name);
      if (list === undefined) return [name, field];
      if (field !== null) throw new Error(`${where}: ${name} is there twice`);
      lists.delete(name);
      return [name, unpackList(list, `${where}.${name}`)];
    });
    if (lists.size > 0) throw new Error(`${where}: a list the command has no place for`);
    return { ...command, envelope: { ...envelope, command: Object.fromEntries(whole) } };
  });
}

function unpackList(value: unknown, at: string): readonly Record<string, number>[] {
  const raw = asRecord(value, at);
  const keys = asArray(raw.keys, `${at}.keys`).map((key) => asString(key, `${at}.keys`, MAX_KEY_LENGTH));
  const numbers = asArray(raw.rows, `${at}.rows`);
  const rows = numbers.length / keys.length;
  if (keys.length > MAX_PACKED_KEYS || !Number.isInteger(rows) || rows > MAX_PACKED_ROWS)
    throw new Error(`${at}: not the rows of a list`);
  const above = keys.map(() => 0);
  return Array.from({ length: rows }, (_, row) =>
    Object.fromEntries(
      keys.map((key, column) => {
        const difference = numbers[row * keys.length + column];
        const number = (above[column] ?? 0) + (typeof difference === 'number' ? difference : Number.NaN);
        if (!isPackable(number)) throw new Error(`${at}.rows: expected whole numbers`);
        above[column] = number;
        return [key, number];
      }),
    ),
  );
}

function isRow(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPackable(value: unknown): value is number {
  return Number.isSafeInteger(value) && Math.abs(value as number) <= MAX_PACKED_NUMBER;
}
