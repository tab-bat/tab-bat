/**
 * "Unknown" as a value of its own (CONTRIBUTING.md, rule 3): a read that failed is neither
 * "not there" nor "empty". Its callers keep things as they are and try again later.
 */

/** A read that failed: what is there is not known. */
export const UNKNOWN: unique symbol = Symbol('unknown');
export type Unknown = typeof UNKNOWN;

/**
 * What the promise gives, or `UNKNOWN` if it fails. For reads from storage locations and
 * other stores, where an error must not be taken for "not there".
 */
export async function unknownOnError<T>(promise: Promise<T>): Promise<T | Unknown> {
  try {
    return await promise;
  } catch {
    // ignore: the caller gets UNKNOWN and keeps things as they are.
    return UNKNOWN;
  }
}

/** Whether a value read is known. */
export const isKnown = <T>(value: T | Unknown): value is T => value !== UNKNOWN;
