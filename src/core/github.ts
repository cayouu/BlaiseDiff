/** Knows the pages of GitHub that are about a repository. BlaiseDiff only opens them. */

/**
 * What Git accepts for a repository on GitHub: `https://github.com/owner/name.git`, the same with
 * `ssh`, or `git@github.com:owner/name`. What precedes the `@` can be a password: it is left out.
 */
const ADDRESS =
  /^(?:(?:https?|ssh|git):\/\/(?:[^/@]*@)?(?:www\.)?github\.com(?::\d+)?\/|(?:[^/@:]+@)?github\.com:\/?)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;

/** The page of a repository, from the address of a remote. Missing when it is not on GitHub. */
export function findGitHub(remote: string): string | undefined {
  const [, owner, name] = ADDRESS.exec(remote) ?? [];
  return owner === undefined || name === undefined
    ? undefined
    : `https://github.com/${owner}/${name}`;
}

export const commitPage = (repository: string, commit: string) => `${repository}/commit/${commit}`;

/** The page that creates a pull request for a branch. */
export const pullRequestPage = (repository: string, branch: string) =>
  `${repository}/pull/new/${branch.split('/').map(encodeURIComponent).join('/')}`;
