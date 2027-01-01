/** Small helpers shared across commands. */

/**
 * What every command function answers with: `data` is the plain value, for
 * `--json` and for callers; `text` is what a person reads.
 */
export type CommandResult<T = unknown> = {
  data: T;
  text: string;
  /** The command ran and reported that it could not do what was asked. */
  failed?: boolean;
};

/** A Date (or an already-serialized date string) as an ISO-8601 string. */
export function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

/** First line, whitespace collapsed, truncated with an ellipsis past `max`. */
export function oneLine(text: string, max = 72): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Structural equality over JSON-shaped values; key order is ignored. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao);
  if (keys.length !== Object.keys(bo).length) return false;
  return keys.every((k) => deepEqual(ao[k], bo[k]));
}
