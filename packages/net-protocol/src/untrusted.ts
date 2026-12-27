/** How much of an untrusted value a refusal quotes back. */
const PREVIEW_LENGTH = 40;

export function typeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

export function asRecord(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${at}: expected an object, got ${typeName(value)}`);
  }
  return value as Record<string, unknown>;
}

export function asArray(value: unknown, at: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${at}: expected an array, got ${typeName(value)}`);
  return value;
}

/** An array of at most `max` entries, each read under its own path. */
export function asList<T>(
  value: unknown,
  at: string,
  max: number,
  parse: (entry: unknown, at: string) => T,
): readonly T[] {
  const entries = asArray(value, at);
  if (entries.length > max) throw new Error(`${at}: more than ${max} entries`);
  return entries.map((entry, i) => parse(entry, `${at}[${i}]`));
}

/** A short quote of an untrusted value for a refusal, so the refusal itself stays within its cap. Only what is
 *  quoted is written out: the value may be megabytes long, or nest without end. */
export function preview(value: unknown): string {
  if (typeof value === 'object') return typeName(value);
  const quoted = typeof value === 'string' ? value.slice(0, PREVIEW_LENGTH) : value;
  const text = JSON.stringify(quoted) ?? typeName(value);
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}...` : text;
}

export function asInteger(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${at}: expected a safe integer, got ${preview(value)}`);
  }
  return value;
}

export function asCount(value: unknown, at: string): number {
  const n = asInteger(value, at);
  if (n < 0) throw new Error(`${at}: expected a non-negative integer, got ${n}`);
  return n;
}

export function asBoolean(value: unknown, at: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${at}: expected a boolean, got ${typeName(value)}`);
  return value;
}

export function asString(value: unknown, at: string, maxLength: number): string {
  if (typeof value !== 'string') throw new Error(`${at}: expected a string, got ${typeName(value)}`);
  if (value.length > maxLength) throw new Error(`${at}: longer than ${maxLength} characters`);
  return value;
}

export function asNonNegativeNumber(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${at}: expected a non-negative number, got ${preview(value)}`);
  }
  return value;
}

export function asPositiveNumber(value: unknown, at: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) {
    throw new Error(`${at}: expected a number in (0, ${max}], got ${preview(value)}`);
  }
  return value;
}

/** The keys of a record keyed by every member of a union: a member added to the union without a key
 *  fails to compile, so the list can never fall behind the type. */
export function keysOf<T extends string>(set: { readonly [K in T]: true }): readonly T[] {
  return Object.keys(set) as T[];
}

export function asOneOf<T extends string>(value: unknown, options: readonly T[], at: string): T {
  const found = options.find((option) => option === value);
  if (found === undefined) {
    throw new Error(`${at}: expected one of ${options.join(', ')}, got ${preview(value)}`);
  }
  return found;
}
