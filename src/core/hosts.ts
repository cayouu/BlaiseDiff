import type { Repository } from '../protocol.ts';

/** Where a repository can have web pages. BlaiseDiff only opens them. */
export type Host = NonNullable<Repository['host']>;

/** A repository on one of these hosts, with the address of its page. */
export interface Project {
  host: Host;
  page: string;
}

interface Pages {
  /** What the user reads, in every language. */
  name: string;
  /** What precedes the hash of a commit, after the page of the repository. */
  commit: string;
  /** The page that asks to merge a branch into another one, after the page of the repository. */
  request: (branch: string, base: string, owner: string) => string;
}

const encodePath = (name: string) => name.split('/').map(encodeURIComponent).join('/');

const hosts: Readonly<Record<Host, Pages>> = {
  azure: {
    name: 'Azure DevOps',
    commit: '/commit/',
    request: (branch) => `/pullrequestcreate?sourceRef=${encodeURIComponent(branch)}`,
  },
  bitbucket: {
    name: 'Bitbucket',
    commit: '/commits/',
    request: (branch) => `/pull-requests/new?source=${encodeURIComponent(branch)}`,
  },
  gitee: {
    name: 'Gitee',
    commit: '/commit/',
    // The only one that does not choose the other branch by itself.
    request: (branch, base, owner) =>
      `/pull/new/${owner}:${encodePath(branch)}...${owner}:${encodePath(base)}`,
  },
  github: {
    name: 'GitHub',
    commit: '/commit/',
    request: (branch) => `/pull/new/${encodePath(branch)}`,
  },
  gitlab: {
    name: 'GitLab',
    commit: '/-/commit/',
    request: (branch) =>
      `/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}`,
  },
};

export const nameOf = (host: Host) => hosts[host].name;

export const commitPage = ({ host, page }: Project, commit: string) =>
  `${page}${hosts[host].commit}${commit}`;

/** The page that creates a pull request, or a merge request, for a branch. */
export function requestPage({ host, page }: Project, branch: string, base: string): string {
  const [, owner = ''] = new URL(page).pathname.split('/');
  return `${page}${hosts[host].request(branch, base, owner)}`;
}

/**
 * What Git accepts for a remote repository: `https://github.com/owner/name.git`, the same with
 * `ssh`, or `git@github.com:owner/name`. What precedes the `@` can be a password: it is left out.
 */
const ADDRESS =
  /^(?:(?:https?|ssh|git):\/\/(?:[^/@]*@)?([\w.-]+)(?::\d+)?\/|(?:[^/@:]+@)?([\w.-]+):\/?)(.+?)\/?$/i;

/** Some have another domain for `ssh`, on a port that companies do not block. */
const domains: ReadonlyMap<string, Exclude<Host, 'azure'>> = new Map([
  ['bitbucket.org', 'bitbucket'],
  ['altssh.bitbucket.org', 'bitbucket'],
  ['gitee.com', 'gitee'],
  ['github.com', 'github'],
  ['www.github.com', 'github'],
  ['ssh.github.com', 'github'],
  ['gitlab.com', 'gitlab'],
  ['altssh.gitlab.com', 'gitlab'],
]);

/** Finds a repository from the address of a remote. Missing when it is on none of these hosts. */
export function findProject(remote: string): Project | undefined {
  const [, web, ssh, path = ''] = ADDRESS.exec(remote) ?? [];
  const domain = (web ?? ssh ?? '').toLowerCase();
  const host = domains.get(domain);
  if (host === undefined) return findOnAzure(domain, path);
  const project = path.replace(/\.git$/i, '');
  // Only GitLab has groups inside groups.
  const isKnown = (host === 'gitlab' ? /^[\w.-]+(\/[\w.-]+)+$/ : /^[\w.-]+\/[\w.-]+$/).test(
    project,
  );
  return isKnown ? { host, page: `https://${domainOf[host]}/${project}` } : undefined;
}

const domainOf = {
  bitbucket: 'bitbucket.org',
  gitee: 'gitee.com',
  github: 'github.com',
  gitlab: 'gitlab.com',
};

/**
 * Azure DevOps has an organization, a project, then a repository, whose names can have spaces. An
 * address without the project is the one of the repository that has its name.
 */
function findOnAzure(domain: string, path: string): Project | undefined {
  // The addresses from before its present name, which still work.
  const [, former] = /^([\w-]+)\.visualstudio\.com$/.exec(domain) ?? [];
  const isSsh = domain === 'ssh.dev.azure.com' || former === 'vs-ssh';
  if (!isSsh && former === undefined && domain !== 'dev.azure.com') return undefined;

  const full = isSsh || former === undefined ? path : `${former}/${path}`;
  const pattern = isSsh
    ? /^v3\/([^/]+)\/([^/]+)\/([^/]+)$/
    : /^([^/]+)\/(?:DefaultCollection\/)?(?:([^/]+)\/)?_git\/([^/]+)$/i;
  const [, organization, project, name] = pattern.exec(full) ?? [];
  if (organization === undefined || name === undefined) return undefined;
  try {
    const [owner, parent, child] = [organization, project ?? name, name].map((part) =>
      encodeURIComponent(decodeURIComponent(part)),
    );
    return { host: 'azure', page: `https://dev.azure.com/${owner}/${parent}/_git/${child}` };
  } catch {
    return undefined; // A `%` that does not encode anything.
  }
}
