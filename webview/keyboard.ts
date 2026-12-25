/** Ctrl+A, or Cmd+A on a Mac. */
export function isSelectAll({ key, ctrlKey, metaKey }: KeyboardEvent): boolean {
  return key.toLowerCase() === 'a' && (ctrlKey || metaKey);
}
