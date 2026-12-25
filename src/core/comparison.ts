/** Reads what `git diff-tree --raw --numstat -z` says of the files that differ. */
import type { ComparedFile, FileStatus } from '../protocol.ts';

/** A file as it is in a commit. */
export interface Version {
  path: string;
  /** Of its content or, for a submodule, of the commit it is at. */
  hash: string;
  isSubmodule: boolean;
}

/** A file that differs between two commits. */
export interface Difference {
  file: ComparedFile;
  /** Missing when the file is new. */
  before: Version | undefined;
  /** Missing when the file was deleted. */
  after: Version | undefined;
}

const statuses: Readonly<Record<string, FileStatus>> = {
  A: 'added',
  C: 'copied',
  D: 'deleted',
  M: 'modified',
  R: 'renamed',
  T: 'typeChanged',
};

const NO_FILE = '000000';
const SUBMODULE = '160000';

/** NUL ends each field. The files come first, each one with its versions, then their lines. */
export function parseDifferences(output: string): Difference[] {
  const differences = new Map<string, Difference>();
  const fields = output.split('\0').slice(0, -1).values();
  const next = () => fields.next().value ?? '';

  for (const field of fields) {
    if (field.startsWith(':')) {
      const [oldMode = '', mode = '', oldHash = '', hash = '', letter = ''] = field
        .slice(1)
        .split(' ');
      const status = statuses[letter.charAt(0)] ?? 'modified';
      const oldPath = next();
      const path = status === 'renamed' || status === 'copied' ? next() : oldPath;
      differences.set(path, {
        file: { path, from: path === oldPath ? undefined : oldPath, status, lines: undefined },
        before: readVersion(oldPath, oldMode, oldHash),
        after: readVersion(path, mode, hash),
      });
      continue;
    }

    const [, added = '', removed = '', name = ''] = /^(\S+)\t(\S+)\t(.*)$/s.exec(field) ?? [];
    // The two paths of a renamed file come next, the old one first.
    if (name === '') next();
    const difference = differences.get(name || next());
    // Git writes `-` instead of numbers for a binary file.
    if (!difference || added === '-') continue;
    difference.file.lines = { added: Number(added), removed: Number(removed) };
  }
  return [...differences.values()];
}

function readVersion(path: string, mode: string, hash: string): Version | undefined {
  return mode === NO_FILE ? undefined : { path, hash, isSubmodule: mode === SUBMODULE };
}
