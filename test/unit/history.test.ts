import { describe, expect, it } from 'vitest';
import {
  groupLabels,
  parseCommits,
  parseDefaultBranch,
  parseDetails,
  parseMessages,
  parseRefs,
} from '../../src/core/history.ts';

const main = '51484941f952d4e37e587852712e5edd61144299';
const merge = 'd24ab69ef2abb4d0779cd08773cb2d7adc43b018';
const total = '2823fb019f7bd69bc3b3c8a2f97e04035974491f';
const exported = '157ab6a6254d408545a5457af27883dcd06ca94b';
const tag = '8123e0ef6a61c2f54d3b00401dac1605a1c8b1d5';

/** Writes fields the way Git does. */
const lines = (...all: string[][]) => all.map((fields) => `${fields.join('\0')}\n`).join('');

describe('parseRefs', () => {
  it('names the branches and the tags, and finds their commit', () => {
    const output = lines(
      ['refs/heads/feature/export', exported, '', ' ', '', ''],
      ['refs/heads/main', main, '', '*', '', 'refs/remotes/origin/main'],
      ['refs/remotes/origin/HEAD', main, '', ' ', 'refs/remotes/origin/main', ''],
      ['refs/remotes/origin/main', merge, '', ' ', ''],
      ['refs/tags/light', main, '', ' ', ''],
      ['refs/tags/v1.0', tag, merge, ' ', ''],
    );
    expect(parseRefs(output)).toEqual([
      {
        ref: 'refs/heads/feature/export',
        commit: exported,
        label: { kind: 'branch', name: 'feature/export' },
      },
      {
        ref: 'refs/heads/main',
        commit: main,
        label: { kind: 'currentBranch', name: 'main' },
        upstream: 'refs/remotes/origin/main',
      },
      {
        ref: 'refs/remotes/origin/main',
        commit: merge,
        label: { kind: 'remoteBranch', name: 'origin/main' },
      },
      { ref: 'refs/tags/light', commit: main, label: { kind: 'tag', name: 'light' } },
      { ref: 'refs/tags/v1.0', commit: merge, label: { kind: 'tag', name: 'v1.0' } },
    ]);
  });

  it('finds nothing in an empty repository', () => {
    expect(parseRefs('')).toEqual([]);
  });
});

it('finds the default branch of the remote, the one of origin first', () => {
  const head = (remote: string, branch: string) => [
    ...[`refs/remotes/${remote}/HEAD`, main, '', ' '],
    `refs/remotes/${remote}/${branch}`,
  ];
  const [fork, origin] = [head('fork', 'main'), head('origin', 'develop')];
  expect(parseDefaultBranch(lines(fork, origin))).toBe('refs/remotes/origin/develop');
  expect(parseDefaultBranch(lines(fork))).toBe('refs/remotes/fork/main');
  expect(
    parseDefaultBranch(lines(['refs/remotes/origin/main', main, '', ' ', ''])),
  ).toBeUndefined();
});

it('puts the labels that matter most first', () => {
  const labels = (['stash', 'tag', 'remoteBranch', 'branch', 'currentBranch', 'head'] as const).map(
    (kind) => ({ kind, name: kind }),
  );
  const groups = groupLabels([
    ...labels.map((label) => ({ ref: '', commit: main, label })),
    { ref: '', commit: merge, label: { kind: 'tag', name: 'v1.0' } },
  ]);
  expect(groups.get(main)).toEqual(labels.toReversed());
  expect(groups.get(merge)).toHaveLength(1);
});

describe('parseCommits', () => {
  const commit = (hash: string, parents: string, author: string, date: string, subject: string) =>
    [hash, parents, author, date, subject, ''].join('\0');

  it('reads what the list shows', () => {
    const output =
      commit(main, merge, 'Ana', '1767625200', 'Fix the total') +
      commit(merge, `${total} ${exported}`, 'Ana', '1767618000', "Merge branch 'feature/export'");
    const labels = [{ kind: 'tag', name: 'v1.0' } as const];

    expect(parseCommits(output, new Map([[merge, labels]]))).toEqual([
      {
        hash: main,
        parents: [merge],
        subject: 'Fix the total',
        author: 'Ana',
        date: 1767625200,
        labels: [],
      },
      {
        hash: merge,
        parents: [total, exported],
        subject: "Merge branch 'feature/export'",
        author: 'Ana',
        date: 1767618000,
        labels,
      },
    ]);
  });

  it('finds nothing after the last commit', () => {
    expect(parseCommits('', new Map())).toEqual([]);
  });

  it('reads the rest of each message when Git writes it, for the user to look for words', () => {
    const output =
      [
        main,
        merge,
        'Ana',
        '1767625200',
        'Fix the total',
        'It was always 0.\n\nFound by a user.\n',
      ].join('\0') +
      '\0' +
      commit(merge, total, 'Luc', '1767618000', 'Add the export');
    const read = parseMessages(output, new Map());
    expect(read.map(([{ subject, author }, body]) => [subject, author, body])).toEqual([
      ['Fix the total', 'Ana', 'It was always 0.\n\nFound by a user.\n'],
      ['Add the export', 'Luc', ''],
    ]);
    expect(read[1]?.[0]).toMatchObject({ hash: merge, parents: [total] });
  });

  it.each([
    ['an empty message and no author', commit(main, '', '', '0', '')],
    ['no date', commit(main, '', '', '', '')],
    ['a date beyond what JavaScript can write', commit(main, '', '', '99999999999999999999', '')],
    ['a date before 1970', commit(main, '', '', '-5', '')],
  ])('accepts %s', (_case, output) => {
    const nothing = { parents: [], subject: '', author: '', date: 0, labels: [] };
    expect(parseCommits(output, new Map())).toEqual([{ hash: main, ...nothing }]);
  });
});

it('reads the whole message of a commit, its author and who applied it', () => {
  const output = [
    main,
    merge,
    ...['Ana', 'ana@example.com', '1767625200'],
    ...['Luc', 'luc@example.com', '1767711600'],
    'Fix the total',
    'It was always 0.\n\nFound by a user.\n',
  ];
  expect(parseDetails(`${output.join('\0')}\n`)).toEqual({
    hash: main,
    parents: [merge],
    subject: 'Fix the total',
    body: 'It was always 0.\n\nFound by a user.',
    author: { name: 'Ana', email: 'ana@example.com', date: 1767625200 },
    committer: { name: 'Luc', email: 'luc@example.com', date: 1767711600 },
  });
});
