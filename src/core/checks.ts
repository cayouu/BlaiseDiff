/**
 * Checks of the values that come from the other half of the extension.
 * Types are deduced from their check, so that the two cannot disagree.
 */

export type Check<T> = (value: unknown) => value is T;

/** The type that a check accepts. */
export type Checked<C> = C extends Check<infer T> ? T : never;

export const isString: Check<string> = (value) => typeof value === 'string';

export const isBoolean: Check<boolean> = (value) => typeof value === 'boolean';

/** A whole number, zero or more. */
export const isCount: Check<number> = (value): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/** The full hash of a Git object: BlaiseDiff never gives Git another name for a commit. */
export const isHash: Check<string> = (value): value is string =>
  typeof value === 'string' && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(value);

export function isOneOf<const T extends string>(...allowed: T[]): Check<T> {
  return (value): value is T => allowed.includes(value as T);
}

export function isListOf<T>(isItem: Check<T>): Check<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every((item) => isItem(item));
}

export function isOptional<T>(isPresent: Check<T>): Check<T | undefined> {
  return (value): value is T | undefined => value === undefined || isPresent(value);
}

export function isEither<A, B>(isFirst: Check<A>, isSecond: Check<B>): Check<A | B> {
  return (value): value is A | B => isFirst(value) || isSecond(value);
}

type Fields = Readonly<Record<string, Check<unknown>>>;

/** An object that has at least these fields. */
export function isShape<F extends Fields>(
  fields: F,
): Check<{ [Name in keyof F]: Checked<F[Name]> }> {
  const checks = Object.entries(fields);
  return (value): value is { [Name in keyof F]: Checked<F[Name]> } =>
    typeof value === 'object' &&
    value !== null &&
    checks.every(([name, check]) => check((value as Record<string, unknown>)[name]));
}
