/** Writes what Claude Code is told about conflicts. The user reads it, then sends it or not. */
import type { Repository } from '../protocol.ts';
import type { Translate } from './i18n.ts';

/** Beyond this, the list would bury the rest of the message: Claude Code can ask Git for it. */
const MOST_FILES = 20;

export interface Conflicts {
  /** What Git started. Missing for a stash. */
  operation: Repository['operation'];
  /** The branch that receives the changes. Missing when HEAD is detached. */
  branch: string | undefined;
  /** What is merged into the branch, or what it is rebased onto. */
  other: string | undefined;
  /** The hash of the commit that Git stopped on, except for a merge. */
  commit: string | undefined;
  /** Where the repository is, when it is not where Claude Code starts. */
  folder: string | undefined;
  /** The files, relative to the repository. */
  paths: readonly string[];
}

/** The message has names of branches and of files, but nothing of what the files contain. */
export function describeConflicts(conflicts: Conflicts, t: Translate): string {
  const { operation = 'stash', branch, other, commit, folder, paths } = conflicts;
  const names = {
    branch: quote(branch ?? 'HEAD'),
    other: quote(other ?? ''),
    commit: commit?.slice(0, 7) ?? '',
  };
  const count = paths.length;
  const files = [
    t('claude.files', { count }),
    ...(count > MOST_FILES ? [] : paths.map((path) => `- ${quote(path)}`)),
  ];
  return [
    t(`claude.${operation}`, names),
    ...(folder === undefined ? [] : [t('claude.folder', { folder: quote(folder) })]),
    files.join('\n') + (count > MOST_FILES ? ` ${t('claude.list')}` : ''),
    t('claude.task'),
    t('claude.limits'),
  ].join('\n\n');
}

/** Someone else may have chosen these names: whatever they contain, they stay on one line. */
const quote = (name: string) => JSON.stringify(name);
