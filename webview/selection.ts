import type { GroupName } from '../src/protocol.ts';

/** The files selected in the tab: all in the same list. */
export interface Selection {
  readonly group: GroupName;
  readonly paths: ReadonlySet<string>;
  /** The file from which the user extends the selection. */
  readonly anchor: string;
  /** The last file that the user went to: the arrow keys start from it. */
  readonly active: string;
  /** The position of the active file, for another one to take over when it leaves the list. */
  readonly index: number;
}

/** A plain click, with Ctrl or with Shift. */
export type Gesture = 'only' | 'toggle' | 'extend';

/** The new selection after the user goes to a file. `files` are the paths of its list. */
export function goTo(
  path: string,
  gesture: Gesture,
  group: GroupName,
  files: readonly string[],
  selection: Selection | undefined,
): Selection {
  const index = files.indexOf(path);
  const only = { group, paths: new Set([path]), anchor: path, active: path, index };
  if (selection?.group !== group || gesture === 'only') return only;

  if (gesture === 'toggle') {
    const paths = new Set(selection.paths);
    if (!paths.delete(path)) paths.add(path);
    return { ...only, paths };
  }

  const anchor = files.indexOf(selection.anchor);
  if (anchor < 0) return only;
  const range = files.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
  return { ...only, paths: new Set(range), anchor: selection.anchor };
}

export function selectAll(group: GroupName, files: readonly string[], active: string): Selection {
  return {
    group,
    paths: new Set(files),
    anchor: files[0] ?? active,
    active,
    index: files.indexOf(active),
  };
}

/** What remains of the selection now that the list has these files. */
export function follow(selection: Selection, files: readonly string[]): Selection | undefined {
  const index = files.indexOf(selection.active);
  const paths = new Set(files.filter((path) => selection.paths.has(path)));
  if (index >= 0) return { ...selection, paths, index };

  const active = files[Math.min(selection.index, files.length - 1)];
  return active === undefined
    ? undefined
    : { ...selection, paths, anchor: active, active, index: files.indexOf(active) };
}
