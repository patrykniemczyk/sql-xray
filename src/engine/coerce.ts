/**
 * Coercions MySQL applies to values, shared by operators and functions.
 */
export function toNumber(value: number | string): number {
  if (typeof value === "number") return value;
  // MySQL reads the numeric prefix of a string and treats anything else as 0.
  const prefix = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i.exec(value);
  return prefix ? Number(prefix[0]) : 0;
}

/** Hides binary floating point noise, so that 0.1 + 0.2 = 0.3 holds as with DECIMAL. */
export const clean = (value: number) =>
  Number.isInteger(value) ? value + 0 : Number(value.toPrecision(15));
