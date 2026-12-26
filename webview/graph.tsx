import { useMemo } from 'preact/hooks';
import type { GraphRow } from '../src/core/graph.ts';

/** In pixels. A row of the graph is as tall as a row of the list. */
const HEIGHT = 24;
const MIDDLE = HEIGHT / 2;
const LANE_WIDTH = 12;
/** The radius of the circle of a commit. */
const RADIUS = 4;
/** How far below the middle of their row the line of the uncommitted changes starts. */
const GAP = 6;
/** How many colours the theme has for the lanes, after the one of the first lane. */
const COLOURS = 5;

const middleOf = (lane: number) => lane * LANE_WIDTH + LANE_WIDTH / 2;
/** The class that gives a lane its colour. Only the first lane has the first colour. */
const colourOf = (lane: number) => `lane${lane === 0 ? 0 : ((lane - 1) % COLOURS) + 1}`;

interface GraphCellProps {
  row: GraphRow;
  /** How many lanes the graph has. */
  width: number;
  /** For the uncommitted changes, which are not a commit yet. */
  isHollow?: boolean;
  /** For a stash, which has a square instead of the circle of a commit. */
  isStash?: boolean;
}

/**
 * What the graph draws on a row: the lines that go by, those that reach the commit from the row
 * above, and those that leave it for the row below. Each row draws its own part of the lines.
 */
export function GraphCell({ row, width, isHollow = false, isStash = false }: GraphCellProps) {
  // Preact skips what does not change. Otherwise, it would draw every row again on each scroll.
  return useMemo(() => {
    const { lane, above, from, to, isUncommitted } = row;
    const x = middleOf(lane);
    /** The line of the uncommitted changes is dashed, down to the current commit. */
    const classOf = (other: number, isAboveCommit: boolean) =>
      other === 0 && isUncommitted && isAboveCommit ? `${colourOf(other)} dashed` : colourOf(other);
    return (
      <svg class="graph" aria-hidden="true" width={width * LANE_WIDTH} height={HEIGHT}>
        {above
          .filter((other) => !from.includes(other))
          .map((other) => (
            <path key={other} class={classOf(other, true)} d={`M${middleOf(other)} 0V${HEIGHT}`} />
          ))}
        {from.map((other) => (
          <path key={other} class={classOf(other, true)} d={`${turn(other, lane, 0)}H${x}`} />
        ))}
        {to.map((other) => (
          <path
            key={other}
            class={classOf(other, isHollow)}
            // The line of the uncommitted changes starts below their circle, which is empty.
            d={isHollow ? `M${x} ${MIDDLE + GAP}V${HEIGHT}` : `${turn(other, lane, HEIGHT)}H${x}`}
          />
        ))}
        {isStash ? (
          <rect
            class={colourOf(lane)}
            x={x - RADIUS}
            y={MIDDLE - RADIUS}
            width={2 * RADIUS}
            height={2 * RADIUS}
          />
        ) : (
          <circle
            class={isHollow ? `${colourOf(lane)} hollow` : colourOf(lane)}
            cx={x}
            cy={MIDDLE}
            r={isHollow ? RADIUS - 0.5 : RADIUS}
          />
        )}
      </svg>
    );
  }, [row, width, isHollow, isStash]);
}

/**
 * The start of the path of a line that comes from an `edge` of the row, the top one or the bottom
 * one, in a lane, and turns towards the commit. What remains is to go to the lane of the commit.
 * The turn takes the whole way to the next lane: two lines that follow each other in a lane, one
 * that ends at the commit and one that starts from it, do not look like a single one.
 */
function turn(lane: number, commit: number, edge: 0 | typeof HEIGHT): string {
  const x = middleOf(lane);
  if (lane === commit) return `M${x} ${edge}V${MIDDLE}`;
  const next = commit < lane ? x - LANE_WIDTH : x + LANE_WIDTH;
  return `M${x} ${edge}Q${x} ${MIDDLE} ${next} ${MIDDLE}`;
}
