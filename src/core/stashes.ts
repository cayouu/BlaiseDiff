/** Reads what Git says of the stashes. NUL separates the fields: none of them can contain it. */
import type { Stash } from '../protocol.ts';
import { parseDate } from './history.ts';

/** What to ask `git stash list -z` for. */
export const STASH_FORMAT = '%H%x00%P%x00%aN%x00%at%x00%gs';
const WIDTH = 5;

/** What Git writes before the message of a stash. Without a message, it names the commit. */
const ORIGIN = /^(WIP on|On) ([^:]+): (.*)$/s;
/** What Git writes instead of a branch when HEAD is detached. */
const NO_BRANCH = '(no branch)';

/** The most recent one first. The place of a stash in the list of Git is its number. */
export function parseStashes(output: string): Stash[] {
  const fields = output.split('\0');
  const stashes: Stash[] = [];
  // Git also ends the last stash with NUL.
  for (let start = 0; start < fields.length - 1; start += WIDTH) {
    const stash = fields.slice(start, start + WIDTH);
    const [hash = '', parents = '', author = '', date = '', said = ''] = stash;
    // The second commit has what was staged: Git keeps it apart.
    const [base, staged, untracked] = parents.split(' ');
    // An old Git could store any commit as a stash, but does nothing with this one.
    if (!base || staged === undefined) continue;
    const [, kind, branch, message = ''] = ORIGIN.exec(said) ?? [];
    stashes.push({
      index: start / WIDTH,
      hash,
      base,
      untracked,
      message: kind === 'On' ? message : said,
      branch: branch === NO_BRANCH ? undefined : branch,
      author,
      date: parseDate(date),
    });
  }
  return stashes;
}
