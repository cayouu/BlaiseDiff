/**
 * Places the commits in lanes, to draw the graph of the branches. A commit takes the lane of its
 * first child, and gives it to its first parent: a branch stays in its lane until the commit that
 * it started from. Lanes are numbered from 0, at the start of the row.
 */
import type { Commit } from '../protocol.ts';

/** What the graph draws on a row. */
export interface GraphRow {
  /** The lane of the commit. */
  lane: number;
  /** The lanes that have a line at the top of the row, in their order. */
  above: readonly number[];
  /** Those whose line ends at the commit: they come from its children. */
  from: readonly number[];
  /** The lanes of the lines that start at the commit: they go to its parents. */
  to: readonly number[];
  /** Whether the line of the first lane links the uncommitted changes to the current commit. */
  isUncommitted: boolean;
}

export interface Graph {
  /** The row of the uncommitted changes, then the one of each commit. */
  rows: readonly GraphRow[];
  /** How many lanes the widest row has. */
  width: number;
  /** The commit that the line of each lane goes to, below the last row. */
  lanes: readonly (string | undefined)[];
  /** The current commit, until it has its row. */
  head: string | undefined;
}

const none: readonly number[] = [];

/** Most rows have the same lists: they share them, in a history of 100,000 commits. */
const singles: (readonly number[])[] = [];
const share = (lanes: readonly number[]): readonly number[] => {
  const [lane] = lanes;
  if (lane === undefined) return none;
  return lanes.length === 1 ? (singles[lane] ??= [lane]) : lanes;
};

/**
 * The graph before the first commit. The uncommitted changes lead to `head`, the current commit:
 * leave it out when the commits to come do not have it.
 */
export function startGraph(head: string | undefined): Graph {
  const isUncommitted = head !== undefined;
  const to = share(isUncommitted ? [0] : none);
  return {
    rows: [{ lane: 0, above: none, from: none, to, isUncommitted }],
    width: 1,
    lanes: isUncommitted ? [head] : [],
    head,
  };
}

/**
 * The graph of commits that do not follow each other, as when the list only has those that the
 * user looks for: no line, and each commit alone in the first lane.
 */
export function scatter(count: number): Graph {
  const alone: GraphRow = { lane: 0, above: none, from: none, to: none, isUncommitted: false };
  return {
    rows: Array.from({ length: count + 1 }, () => alone),
    width: 1,
    lanes: [],
    head: undefined,
  };
}

/** Adds the commits that follow those of the graph. Each one must come after all its children. */
export function extendGraph(graph: Graph, commits: readonly Commit[]): Graph {
  const lanes = [...graph.lanes];
  const rows = [...graph.rows];
  let { width, head } = graph;
  let above = share(findTaken(lanes));

  for (const { hash, parents } of commits) {
    const from = lanes.flatMap((awaited, lane) => (awaited === hash ? [lane] : []));
    // Nothing leads to the last commit of a branch: it takes the first free lane.
    const lane = from[0] ?? findFree(lanes);
    const isUncommitted = head !== undefined;
    if (hash === head) head = undefined;
    for (const ended of from) lanes[ended] = undefined;

    const to: number[] = [];
    parents.forEach((parent, index) => {
      // The line of another commit may already go to a parent that is merged here.
      let target = index === 0 ? lane : lanes.indexOf(parent);
      // Maybe a lane that ends on this row: branches that follow each other share theirs.
      if (target < 0) target = findFree(lanes);
      lanes[target] = parent;
      if (!to.includes(target)) to.push(target);
    });
    while (lanes.length > 0 && lanes.at(-1) === undefined) lanes.pop();

    rows.push({ lane, above, from: share(from), to: share(to), isUncommitted });
    width = Math.max(width, lane + 1, lanes.length);
    const below = findTaken(lanes);
    // The same list as long as no line starts or ends.
    if (below.length !== above.length || below.some((taken, index) => taken !== above[index])) {
      above = share(below);
    }
  }
  return { rows, width, lanes, head };
}

/** The lanes that have a line. */
const findTaken = (lanes: readonly (string | undefined)[]) =>
  lanes.flatMap((awaited, lane) => (awaited === undefined ? [] : [lane]));

/** The first lane that has no line. */
function findFree(lanes: readonly (string | undefined)[]): number {
  const free = lanes.indexOf(undefined);
  return free < 0 ? lanes.length : free;
}
