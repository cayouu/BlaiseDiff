/** Reads what Git says with `--raw --numstat -z` of the files that differ. */
import { WORKING_TREE, type ComparedFile, type FileStatus } from '../protocol.ts';

/** A file as it is in a commit, or on the disk. */
export interface Version {
  path: string;
  /** Of its content or, for a submodule, of the commit it is at. Missing for a file on the disk. */
  hash: string | undefined;
  isSubmodule: boolean;
  /** What Git calls its mode: `100755` for a program, for instance. */
  mode: string;
}

/** A file that differs between two sides. */
export interface Difference {
  file: ComparedFile;
  /** Missing when the file is new. */
  before: Version | undefined;
  /** Missing when the file was deleted. */
  after: Version | undefined;
}

/**
 * The side whose version of a file the user can bring back on the disk: the one that they look at
 * or, for a file that it no longer has, the other one. None when only the disk has the file.
 */
export function findSource(
  { status }: Pick<ComparedFile, 'status'>,
  after: string,
): 'before' | 'after' | undefined {
  if (after !== WORKING_TREE) return status === 'deleted' ? 'before' : 'after';
  return status === 'added' || status === 'untracked' ? undefined : 'before';
}

const statuses: Readonly<Record<string, FileStatus>> = {
  A: 'added',
  C: 'copied',
  D: 'deleted',
  M: 'modified',
  R: 'renamed',
  T: 'typeChanged',
};

/**
 * Whether two sets of changes can be the same, whatever lines they are on: their patches tell the
 * rest. Before its version 2.39, Git does not tell the content of a binary file there.
 */
export function canBeSame(some: readonly Difference[], others: readonly Difference[]): boolean {
  const found = new Map(others.map((each) => [each.file.path, each]));
  const isInOthers = ({ file, after }: Difference) => {
    const other = found.get(file.path);
    if (other?.file.status !== file.status || other.after?.mode !== after?.mode) return false;
    const hasLines = file.lines !== undefined && !after?.isSubmodule;
    return hasLines || other.after?.hash === after?.hash;
  };
  return some.length === others.length && some.every(isInOthers);
}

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
  return mode === NO_FILE ? undefined : { path, hash, isSubmodule: mode === SUBMODULE, mode };
}
