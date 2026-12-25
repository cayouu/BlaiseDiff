import { describe, expect, it } from 'vitest';
import { extendGraph, scatter, startGraph, type Graph } from '../../src/core/graph.ts';
import type { Commit } from '../../src/protocol.ts';

/** A commit and its parents, by their names. */
const commit = (name: string, ...parents: string[]): Commit => ({
  hash: name,
  parents,
  subject: '',
  author: '',
  date: 0,
  labels: [],
});

/** Each commit, with the names of its parents: `a:b,c` is the merge of `b` and `c`. */
const history = (...commits: string[]) =>
  commits.map((each) => {
    const [name = '', parents = ''] = each.split(':');
    return commit(name, ...parents.split(',').filter((parent) => parent !== ''));
  });

const place = (head: string | undefined, ...commits: string[]) =>
  extendGraph(startGraph(head), history(...commits));

/** The rows of the commits, as `lane | above | from | to`. */
const draw = ({ rows }: Graph) =>
  rows
    .slice(1)
    .map(({ lane, above, from, to }) =>
      [lane, above.join(''), from.join(''), to.join('')].join('|'),
    );

describe('the graph', () => {
  it('keeps a linear history in a single lane', () => {
    const graph = place(undefined, 'c:b', 'b:a', 'a');
    expect(draw(graph)).toEqual(['0|||0', '0|0|0|0', '0|0|0|']);
    expect(graph).toMatchObject({ width: 1, lanes: [], head: undefined });
  });

  it('gives a lane to a branch, from its merge to the commit that it started from', () => {
    const graph = place(undefined, 'merge:main,feature', 'main:start', 'feature:start', 'start');
    expect(draw(graph)).toEqual([
      '0|||01',
      '0|01|0|0',
      // The line of the branch goes on beside the one of `main`.
      '1|01|1|1',
      '0|01|01|',
    ]);
    expect(graph.width).toBe(2);
  });

  it('gives a lane to each parent of a merge of three branches', () => {
    const graph = place(undefined, 'merge:a,b,c', 'a:start', 'b:start', 'c:start', 'start');
    expect(draw(graph)).toEqual(['0|||012', '0|012|0|0', '1|012|1|1', '2|012|2|2', '0|012|012|']);
    expect(graph.width).toBe(3);
  });

  it('ends a lane at each root', () => {
    const graph = place(undefined, 'merge:code,docs', 'code:start', 'docs:guide', 'start', 'guide');
    expect(draw(graph)).toEqual(['0|||01', '0|01|0|0', '1|01|1|1', '0|01|0|', '1|1|1|']);
    expect(graph.lanes).toEqual([]);
  });

  it('puts a branch that is not merged in the first free lane', () => {
    const graph = place(undefined, 'main:start', 'feature:other', 'fix:start', 'other:start');
    expect(draw(graph).slice(0, 3)).toEqual(['0|||0', '1|0||1', '2|01||2']);
    expect(graph.lanes).toEqual(['start', 'start', 'start']);

    // The lane of a branch that ended is free for the next one.
    const next = extendGraph(graph, history('start', 'old:root', 'root'));
    expect(draw(next).slice(4)).toEqual(['0|012|012|', '0|||0', '0|0|0|']);
    expect(next.width).toBe(3);
  });

  it('joins the line of a commit that is already awaited, instead of a new one', () => {
    const graph = place(undefined, 'main:a', 'release:merge', 'merge:b,a', 'a:b', 'b');
    expect(draw(graph)).toEqual([
      '0|||0',
      '1|0||1',
      // Its second parent is the one of `main`.
      '1|01|1|10',
      '0|01|0|0',
      '0|01|01|',
    ]);
  });

  it('gives the lane of a branch that ends to the one that is merged on the same row', () => {
    // As when pull requests follow each other: each one starts from the merge of the previous one.
    const graph = place(
      undefined,
      ...['merge2:merge1,fix2', 'fix2:merge1', 'merge1:start,fix1', 'fix1:start', 'start'],
    );
    expect(draw(graph)).toEqual(['0|||01', '1|01|1|1', '0|01|01|01', '1|01|1|1', '0|01|01|']);
    expect(graph.width).toBe(2);
  });

  it('draws a parent only once when Git gives it twice', () => {
    expect(draw(place(undefined, 'b:a,a', 'a'))).toEqual(['0|||0', '0|0|0|']);
  });
});

describe('the uncommitted changes', () => {
  it('lead to the current commit, beside the commits that came after it', () => {
    const graph = place('main', 'feature:main', 'main:start', 'start');
    expect(graph.rows[0]).toEqual({ lane: 0, above: [], from: [], to: [0], isUncommitted: true });
    expect(draw(graph)).toEqual(['1|0||1', '0|01|01|0', '0|0|0|']);
    expect(graph.rows.map(({ isUncommitted }) => isUncommitted)).toEqual([
      ...[true, true, true],
      false,
    ]);
    expect(graph.head).toBeUndefined();
  });

  it('lead nowhere without a current commit', () => {
    const graph = place(undefined, 'main');
    expect(graph.rows[0]).toEqual({ lane: 0, above: [], from: [], to: [], isUncommitted: false });
    expect(draw(graph)).toEqual(['0|||']);
  });

  it('still wait for the current commit when it is further', () => {
    const graph = place('old', 'main:start');
    expect(graph).toMatchObject({ lanes: ['old', 'start'], head: 'old', width: 2 });
    expect(graph.rows[1]?.isUncommitted).toBe(true);
  });
});

describe('the commits of the next page', () => {
  const commits = history(
    ...['i:h', 'h:g,f', 'g:d', 'f:e,c', 'e:d', 'd:b', 'c:b', 'b:a', 'x:w', 'a', 'w'],
  );

  it('are placed as if they had come with the others', () => {
    const whole = extendGraph(startGraph('h'), commits);
    for (const size of [1, 2, 3, 5, 8]) {
      let graph = startGraph('h');
      for (let from = 0; from < commits.length; from += size) {
        graph = extendGraph(graph, commits.slice(from, from + size));
      }
      expect(graph, `by ${size}`).toEqual(whole);
    }
  });

  it('leave the graph that they extend as it was', () => {
    const first = extendGraph(startGraph('h'), commits.slice(0, 4));
    const copy = structuredClone(first);
    extendGraph(first, commits.slice(4));
    expect(first).toEqual(copy);
  });

  it('share the lists that do not change from a row to the next', () => {
    const { rows } = place(undefined, 'd:c', 'c:b', 'b:a', 'a');
    expect(rows[3]?.above).toBe(rows[2]?.above);
    expect(rows[3]?.to).toBe(rows[2]?.to);
  });

  it('has no line between commits that do not follow each other', () => {
    const graph = scatter(3);
    // The uncommitted changes, then each commit alone in the first lane.
    expect(graph.rows).toHaveLength(4);
    expect(draw(graph)).toEqual(['0|||', '0|||', '0|||']);
    expect(graph).toMatchObject({ width: 1, lanes: [], head: undefined });
    expect(graph.rows[0]).toMatchObject({ lane: 0, to: [], isUncommitted: false });
  });
});
