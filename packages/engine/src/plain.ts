/**
 * Checks that a value survives being saved as JSON, and freezes it so that a
 * game cannot change an old state by accident.
 */
export function freezePlain<T>(value: T, path: string): T {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    throw new Error(`${path} is ${value}, which cannot be saved`);
  }
  if (typeof value !== 'object') {
    throw new Error(`${path} is ${typeof value}, which cannot be saved; use null for "nothing"`);
  }
  if (Array.isArray(value)) {
    // Not forEach, which would skip holes in the array.
    for (let i = 0; i < value.length; i++) freezePlain(value[i] as unknown, `${path}[${i}]`);
  } else {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(`${path} is not a plain object, so it cannot be saved`);
    }
    for (const [key, item] of Object.entries(value)) freezePlain(item as unknown, `${path}.${key}`);
  }
  return Object.freeze(value);
}
