/** A list whose items are built only when asked for. */
export interface List<T> {
  length: number;
  at(index: number): T;
}

export function list<T>(length: number, at: (index: number) => T): List<T> {
  return { length, at };
}

export function toArray<T>(source: List<T>, from = 0, count = source.length): T[] {
  const size = Math.max(0, Math.min(count, source.length - from));
  return Array.from({ length: size }, (_, index) => source.at(from + index));
}
