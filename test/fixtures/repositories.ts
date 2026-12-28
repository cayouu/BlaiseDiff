/**
 * Makes the Git repositories used by the tests, and by hand with `npm run fixtures`.
 * They are identical each time and on every machine, down to the commit hashes.
 */
import { execFile } from 'node:child_process';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { retryUnreadable } from '../../src/git/run.ts';

interface Commit {
  /** Name of the commit in its fixture, for `parents` and `detachedAt`. */
  id: string;
  message: string;
  /** The first commit has none. The others follow the previous one unless told otherwise. */
  parents?: string[];
  branch?: string;
  tag?: string;
  author?: string;
  /** Content of each file added or changed. `null` deletes the file. */
  files?: Record<string, string | Buffer | null>;
  /** Old path, then new path. */
  renames?: Record<string, string>;
}

/** Changes put aside. */
interface Stash {
  /** Where the user is. */
  branch: string;
  message?: string;
  /** The untracked files are only put aside with `includeUntracked`. */
  files: Record<string, string>;
  includeUntracked?: boolean;
}

interface Fixture {
  commits: Commit[];
  /** Checks out this commit instead of `main`, which detaches HEAD. */
  detachedAt?: string;
  /** Made one after the other, once the commits are there: the last one is `stash@{0}`. */
  stashes?: Stash[];
}

const linear: Commit[] = [
  {
    id: 'start',
    message: 'Start the project',
    files: { 'README.md': '# Calculator\n', 'src/add.js': 'export const add = (a, b) => a - b;\n' },
  },
  {
    id: 'fix',
    message: 'Fix the addition\n\nThe result was a subtraction.\nFound by the first user.\n',
    author: 'Luc',
    files: { 'src/add.js': 'export const add = (a, b) => a + b;\n' },
  },
  {
    id: 'notes',
    message: 'Add the meeting notes',
    files: { 'docs/résumé de la réunion.md': 'Décision : garder un seul onglet.\n' },
  },
  {
    id: 'multiply',
    message: 'Add the multiplication',
    author: 'Luc',
    files: { 'src/multiply.js': 'export const multiply = (a, b) => a * b;\n' },
  },
  {
    id: 'cleanup',
    message: 'Remove the meeting notes',
    files: { 'docs/résumé de la réunion.md': null },
  },
];

const merge: Commit[] = [
  { id: 'start', message: 'Start the project', files: { 'README.md': '# Shop\n' } },
  { id: 'cart', message: 'Add the cart', files: { 'cart.js': 'export const cart = [];\n' } },
  {
    id: 'export',
    message: 'Add the export',
    branch: 'feature/export',
    author: 'Luc',
    files: { 'export.js': 'export const toCsv = (rows) => rows.join();\n' },
  },
  {
    id: 'total',
    message: 'Compute the total',
    parents: ['cart'],
    files: { 'cart.js': 'export const cart = [];\nexport const total = () => 0;\n' },
  },
  {
    id: 'merge',
    message: "Merge branch 'feature/export'",
    parents: ['total', 'export'],
    tag: 'v1.0',
    files: { 'export.js': 'export const toCsv = (rows) => rows.join();\n' },
  },
  {
    id: 'search',
    message: 'Add the search',
    branch: 'feature/search',
    author: 'Luc',
    files: { 'search.js': 'export const search = () => [];\n' },
  },
  {
    id: 'fix',
    message: 'Fix the total',
    parents: ['merge'],
    files: { 'cart.js': 'export const cart = [];\nexport const total = () => cart.length;\n' },
  },
];

const text = Array.from({ length: 20 }, (_, line) => `Line ${line + 1}\n`).join('');

const rename: Commit[] = [
  { id: 'start', message: 'Start the project', files: { 'notes.txt': text } },
  { id: 'move', message: 'Move the notes', renames: { 'notes.txt': 'docs/notes.txt' } },
  {
    id: 'edit',
    message: 'Rename and change the notes',
    renames: { 'docs/notes.txt': 'docs/été 2026.txt' },
    files: { 'docs/été 2026.txt': text.replace('Line 10\n', 'Line ten\n') },
  },
];

const pixels = (value: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, value, 0, value]);

const binary: Commit[] = [
  {
    id: 'start',
    message: 'Add the logo',
    files: { 'logo.png': pixels(1), 'README.md': '# Logo\n' },
  },
  { id: 'change', message: 'Change the logo', files: { 'logo.png': pixels(2) } },
];

/** To merge `feature/discount` makes conflicts: a changed line, and a deleted file. */
const conflict: Commit[] = [
  {
    id: 'start',
    message: 'Start the project',
    files: { 'price.js': 'export const price = 10;\n', 'notes.txt': 'To do\n' },
  },
  {
    id: 'discount',
    message: 'Add a discount',
    branch: 'feature/discount',
    author: 'Luc',
    files: { 'price.js': 'export const price = 8;\n', 'notes.txt': 'To do: the discount\n' },
  },
  {
    id: 'raise',
    message: 'Raise the price',
    parents: ['start'],
    files: { 'price.js': 'export const price = 12;\n', 'notes.txt': null },
  },
];

/** To apply the three commits of `feature/shop` elsewhere makes a conflict on the second one. */
const series: Commit[] = [
  {
    id: 'start',
    message: 'Start the project',
    files: { 'price.js': 'export const price = 10;\n' },
  },
  {
    id: 'stock',
    message: 'Add the stock',
    branch: 'feature/shop',
    author: 'Luc',
    files: { 'stock.js': 'export const stock = 3;\n' },
  },
  {
    id: 'discount',
    message: 'Add a discount',
    branch: 'feature/shop',
    author: 'Luc',
    files: { 'price.js': 'export const price = 8;\n' },
  },
  {
    id: 'currency',
    message: 'Add the currency',
    branch: 'feature/shop',
    author: 'Luc',
    files: { 'currency.js': "export const currency = 'EUR';\n" },
  },
  {
    id: 'raise',
    message: 'Raise the price',
    parents: ['start'],
    files: { 'price.js': 'export const price = 12;\n' },
  },
];

/** One stash on a branch, without a message, then one on `main`, with a new file. */
const stashes: Stash[] = [
  {
    branch: 'feature/search',
    files: { 'search.js': 'export const search = (text) => [text];\n' },
  },
  {
    branch: 'main',
    message: 'Show the total: first try',
    files: {
      'cart.js': 'export const cart = [];\nexport const total = () => 42;\n',
      'docs/été.md': '# Total\n',
    },
    includeUntracked: true,
  },
];

/** 10,000 commits. A branch leaves `main` every ten commits, and is merged two commits later. */
const large: Commit[] = Array.from({ length: 10_000 }, (_, index): Commit => {
  const id = (offset = 0) => `c${index + offset}`;
  const commit = {
    id: id(),
    message: `Commit ${index}`,
    files: { [`src/file${index % 50}.txt`]: `Version ${index}\n` },
  };
  if (index % 10 === 7) return { ...commit, branch: 'feature/latest' };
  if (index % 10 === 8) return { ...commit, parents: [id(-2)] };
  if (index % 10 === 9) return { ...commit, parents: [id(-1), id(-2)] };
  return commit;
});

const fixtures = {
  linear: { commits: linear },
  merge: { commits: merge },
  rename: { commits: rename },
  binary: { commits: binary },
  conflict: { commits: conflict },
  series: { commits: series },
  empty: { commits: [] },
  detached: { commits: linear, detachedAt: 'notes' },
  stash: { commits: merge, stashes },
  large: { commits: large },
} satisfies Record<string, Fixture>;

export type FixtureName = keyof typeof fixtures;
export const fixtureNames = Object.keys(fixtures) as FixtureName[];

/** Makes the repository in this directory, which must be empty or missing. */
export async function createRepository(name: FixtureName, directory: string): Promise<void> {
  const { commits, detachedAt, stashes: aside = [] }: Fixture = fixtures[name];

  await mkdir(directory, { recursive: true });
  await git(directory, ['init', '--quiet', '--initial-branch=main']);
  // For what the tests do next in the repository, whatever the settings of the machine.
  await appendFile(
    join(directory, '.git', 'config'),
    '[user]\n\tname = Test\n\temail = test@example.com\n[core]\n\tautocrlf = false\n[commit]\n\tgpgSign = false\n',
  );
  if (commits.length === 0) return;

  await git(directory, ['fast-import', '--quiet'], toFastImport(commits));
  const mark = commits.findIndex((commit) => commit.id === detachedAt) + 1;
  if (mark > 0) {
    // Commits have no name in Git: this one is found by its distance to the tip of `main`.
    await git(directory, ['checkout', '--quiet', '--detach', `main~${commits.length - mark}`]);
  } else {
    await git(directory, ['reset', '--quiet', '--hard']);
  }
  for (const [index, { branch, message, files, includeUntracked }] of aside.entries()) {
    await git(directory, ['checkout', '--quiet', branch]);
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(directory, name)), { recursive: true });
      await writeFile(join(directory, name), content);
    }
    const date = dateOf(commits.length + index);
    await git(
      directory,
      [
        ...['stash', 'push', '--quiet'],
        ...(includeUntracked ? ['--include-untracked'] : []),
        ...(message === undefined ? [] : ['--message', message]),
      ],
      '',
      { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    );
  }
}

/** The commits are an hour apart. */
const dateOf = (index: number) => `${Date.UTC(2026, 0, 5, 9) / 1000 + index * 3600} +0100`;

/** Runs Git without the settings of the user nor those of the machine. */
export const git = (...given: Parameters<typeof runOnce>) =>
  retryUnreadable(() => runOnce(...given));

async function runOnce(
  directory: string,
  args: readonly string[],
  input: string | Buffer = '',
  variables: Readonly<Record<string, string>> = {},
): Promise<string> {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  const running = promisify(execFile)('git', args, {
    cwd: directory,
    env: {
      ...Object.fromEntries(inherited),
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      // Like VS Code, whatever the language of the machine.
      LC_ALL: 'en_US.UTF-8',
      ...variables,
    },
    windowsHide: true,
  });
  running.child.stdin?.on('error', () => {
    // Git may end without reading its input. Its exit code tells whether it failed.
  });
  running.child.stdin?.end(input);
  return (await running).stdout;
}

/** Writes the commits in the format of `git fast-import`, much faster than one command each. */
function toFastImport(commits: readonly Commit[]): Buffer {
  const chunks: (string | Buffer)[] = [];
  const data = (content: string | Buffer) => {
    chunks.push(`data ${Buffer.byteLength(content)}\n`, content, '\n');
  };
  const marks = new Map(commits.map((commit, index) => [commit.id, index + 1]));
  const mark = (id: string) => `:${marks.get(id)}`;
  const path = (name: string) => `"${name.replace(/["\\]/g, '\\$&')}"`;

  commits.forEach((commit, index) => {
    const author = commit.author ?? 'Ana';
    const identity = `${author} <${author.toLowerCase()}@example.com> ${dateOf(index)}`;
    const previous = commits[index - 1];
    const [first, ...others] = commit.parents ?? (previous ? [previous.id] : []);

    chunks.push(`commit refs/heads/${commit.branch ?? 'main'}\nmark :${index + 1}\n`);
    chunks.push(`author ${identity}\ncommitter ${identity}\n`);
    data(commit.message);
    if (first !== undefined) chunks.push(`from ${mark(first)}\n`);
    for (const parent of others) chunks.push(`merge ${mark(parent)}\n`);
    for (const [from, to] of Object.entries(commit.renames ?? {})) {
      chunks.push(`R ${path(from)} ${path(to)}\n`);
    }
    for (const [name, content] of Object.entries(commit.files ?? {})) {
      if (content === null) {
        chunks.push(`D ${path(name)}\n`);
      } else {
        chunks.push(`M 100644 inline ${path(name)}\n`);
        data(content);
      }
    }
    if (commit.tag !== undefined) {
      chunks.push(`tag ${commit.tag}\nfrom :${index + 1}\ntagger ${identity}\n`);
      data(`Version ${commit.tag}`);
    }
  });
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}
