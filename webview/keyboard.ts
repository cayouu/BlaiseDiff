/** Ctrl with a letter, or Cmd on a Mac, and no other key. */
const isShortcut = (letter: string, { key, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent) =>
  key.toLowerCase() === letter && (ctrlKey || metaKey) && !altKey && !shiftKey;

/** Ctrl+A, or Cmd+A on a Mac. */
export function isSelectAll({ key, ctrlKey, metaKey }: KeyboardEvent): boolean {
  return key.toLowerCase() === 'a' && (ctrlKey || metaKey);
}

/** Ctrl+C, or Cmd+C on a Mac. */
export const isCopy = (event: KeyboardEvent) => isShortcut('c', event);

/** Ctrl+F, or Cmd+F on a Mac. */
export const isFind = (event: KeyboardEvent) => isShortcut('f', event);
