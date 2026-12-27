import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { startGraph, type Graph, type GraphRow } from '../src/core/graph.ts';
import type { Translate } from '../src/core/i18n.ts';
import { WORKING_TREE, type Commit, type Label } from '../src/protocol.ts';
import type { Dates } from './dates.ts';
import { GraphCell } from './graph.tsx';
import { isCopy } from './keyboard.ts';
import { Labels } from './labels.tsx';
import type { Point } from './menu.tsx';
import type { Gesture } from './selection.ts';

/** In pixels, as in the style sheet. */
const ROW_HEIGHT = 24;
/** How many rows are drawn above and below those in sight. */
const MARGIN = 20;
/** How many rows the user scrolls before others are drawn. */
const STEP = 10;
/** How many rows before the last one the next commits are asked for. */
const ANTICIPATION = 200;

/** The graph while the extension reads the commits: the uncommitted changes alone. */
const noGraph = startGraph(undefined);

interface CommitListProps {
  /** How many files are not committed. */
  uncommitted: number;
  /** Missing until the extension reads them. */
  commits: readonly Commit[] | undefined;
  /** Where the graph draws the uncommitted changes, then each commit. */
  graph: Graph | undefined;
  /** Whether no other commit follows. */
  isComplete: boolean;
  /** Whether the list only has the commits that the user looks for. */
  isFiltered: boolean;
  /** What Git said if it could not read the commits. */
  failure: string | undefined;
  /** The selected commit, or `WORKING_TREE` for the uncommitted changes. */
  selected: string;
  /** The row of the selected commit, 0 for the uncommitted changes. Missing if it is not loaded. */
  active: number | undefined;
  /** The row that it is compared with, if any. */
  compared: number | undefined;
  /** Whether to load commits until the selected one is there. */
  isSought: boolean;
  /** The commit at the top of the list when it opens. Missing for the uncommitted changes. */
  top: string | undefined;
  /** When the user goes to a commit, or to `WORKING_TREE`. */
  onSelect: (row: string, gesture: Gesture) => void;
  /** When the user presses Enter, to go on with what the selected row shows beside the list. */
  onOpen: () => void;
  /** When the user copies the selected commit. */
  onCopy: (commit: string) => void;
  /** When the user asks for what they can do about a commit, or about one of its labels. */
  onMenu: (commit: string, label: Label | undefined, at: Point) => void;
  /** The commit that a menu is open about, if any. */
  menu: string | undefined;
  /** When the user stops scrolling, with this commit at the top. */
  onScroll: (top: string | undefined) => void;
  /** Asks for the commits that follow the first `from` ones. */
  onMore: (from: number) => void;
  t: Translate;
  dates: Dates;
}

/** The uncommitted changes, then the commits and the stashes. Only the rows in sight are drawn. */
export function CommitList(props: CommitListProps) {
  const { uncommitted, commits = [], isComplete, isFiltered, failure } = props;
  const { selected, active, compared, menu } = props;
  const { graph = noGraph, isSought, t, dates } = props;
  const { onSelect, onOpen, onCopy, onMenu, onScroll, onMore } = props;
  const pane = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const windowHeight = useWindowHeight();

  /** The commit at the top of the pane, and the row from which the others are drawn. */
  const top = useRef(props.top);
  const [start, setStart] = useState(0);
  const followScroll = () => {
    const row = findTopRow(pane.current);
    top.current = commits[row - 1]?.hash;
    setStart(row - (row % STEP));
  };

  // When commits come above those in sight, the latter stay in place.
  useLayoutEffect(() => {
    const row = commits.findIndex(({ hash }) => hash === top.current) + 1;
    if (pane.current && row > 0) {
      pane.current.scrollTop += (row - findTopRow(pane.current)) * ROW_HEIGHT;
    }
  }, [props.commits]);

  /** The last selected commit that the pane showed. */
  const revealed = useRef(selected);
  useLayoutEffect(() => {
    if (!pane.current || active === undefined || revealed.current === selected) return;
    revealed.current = selected;
    reveal(pane.current, active);
  });
  useLayoutEffect(() => {
    // The link that the user followed is gone, and the focus with it.
    if (isSought) list.current?.focus({ preventScroll: true });
  }, [selected, isSought]);

  const count = commits.length + 1;
  const first = Math.max(0, start - MARGIN);
  const last = Math.min(count, start + STEP + Math.ceil(windowHeight / ROW_HEIGHT) + MARGIN);
  const rows = Array.from({ length: Math.max(0, last - first) }, (_, index) => first + index);
  // Screen readers need the selected rows, even out of sight.
  for (const row of [active, compared]) {
    if (row !== undefined && !rows.includes(row)) rows.push(row);
  }

  const isNearEnd = last + ANTICIPATION > count;
  const isMissing = isSought && active === undefined;
  const isWaiting = !isComplete && failure === undefined && (isMissing || isNearEnd);
  /** The commits that were there the last time that others were asked for. */
  const asked = useRef<readonly Commit[]>(undefined);
  useEffect(() => {
    if (!isWaiting || !props.commits || asked.current === props.commits) return;
    asked.current = props.commits;
    onMore(props.commits.length);
  });

  const current = active === undefined ? undefined : commits[active - 1];
  /** Opens the menu of the selected commit, below its row. */
  const openMenu = () => {
    if (!pane.current || !current || active === undefined) return;
    reveal(pane.current, active);
    const row = document.getElementById(idOf(active))?.querySelector('.message');
    const { x = 0, bottom = 0 } = row?.getBoundingClientRect() ?? {};
    onMenu(current.hash, undefined, { x, y: bottom });
  };
  const onContextMenu = (event: MouseEvent) => {
    const row = event.target instanceof Element ? event.target.closest('.row') : null;
    // The Menu key goes to the list itself: it is about the selected row.
    const commit = row ? commits[rowOf(row) - 1] : current;
    if (!commit) return;
    event.preventDefault();
    if (row)
      onMenu(commit.hash, findLabel(event.target, commit), { x: event.clientX, y: event.clientY });
    else openMenu();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isCopy(event) && current) {
      event.preventDefault();
      onCopy(current.hash);
    }
    // The browser does the same, but not on a Mac.
    if (event.key === 'F10' && event.shiftKey) {
      event.preventDefault();
      openMenu();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      onOpen();
      return;
    }
    const page = Math.floor((pane.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1;
    const from = active ?? findTopRow(pane.current);
    const targets = new Map([
      ['ArrowDown', from + 1],
      ['ArrowUp', from - 1],
      ['PageDown', from + page],
      ['PageUp', from - page],
      ['Home', 0],
      ['End', count - 1],
    ]);
    const target = targets.get(event.key);
    if (target === undefined) return;
    event.preventDefault();
    const row = Math.min(Math.max(target, 0), count - 1);
    onSelect(nameOf(commits[row - 1]), event.shiftKey ? 'extend' : 'only');
  };

  return (
    <div
      class="commits"
      ref={pane}
      onScroll={followScroll}
      onScrollEnd={() => onScroll(top.current)}
    >
      <div
        role="listbox"
        aria-label={t('history.title')}
        aria-activedescendant={active === undefined ? undefined : idOf(active)}
        aria-multiselectable="true"
        tabIndex={0}
        ref={list}
        style={{ blockSize: `${count * ROW_HEIGHT}px` }}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
      >
        {rows.map((row) => {
          const commit = commits[row - 1];
          const drawn = graph.rows[row];
          return (
            <div
              key={commit?.hash ?? 'uncommitted'}
              id={idOf(row)}
              role="option"
              class="row"
              // What the user looks for has no graph.
              aria-description={
                commit && drawn && !isFiltered ? describe(commit, drawn, t) : undefined
              }
              aria-selected={row === active || row === compared}
              aria-posinset={row + 1}
              aria-setsize={isComplete ? count : -1}
              data-menu={commit !== undefined && commit.hash === menu}
              style={{ insetBlockStart: `${row * ROW_HEIGHT}px` }}
              onClick={(event) => onSelect(nameOf(commit), gestureOf(event))}
            >
              {drawn && (
                <GraphCell
                  row={drawn}
                  width={graph.width}
                  isHollow={!commit}
                  isStash={commit?.labels.some(({ kind }) => kind === 'stash') ?? false}
                />
              )}
              {commit ? (
                <CommitRow commit={commit} t={t} dates={dates} />
              ) : (
                <span class="message">
                  <span class="subject">{t('history.uncommitted', { count: uncommitted })}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {isWaiting && (
        <p role="status" class="late">
          {t('history.loading')}
        </p>
      )}
      {isFiltered && isComplete && commits.length === 0 && <p role="status">{t('search.none')}</p>}
      {failure !== undefined && (
        <div role="alert">
          <p>{t('history.unreadable')}</p>
          <pre dir="ltr">{failure}</pre>
        </div>
      )}
    </div>
  );
}

const idOf = (row: number) => `commit-${row}`;
const rowOf = ({ id }: Element) => Number(id.slice('commit-'.length));

/** The branch, the tag or the stash of a commit that something happened on. */
function findLabel(target: EventTarget | null, { labels }: Commit): Label | undefined {
  const label = target instanceof Element ? target.closest<HTMLElement>('.label') : null;
  const { kind, name } = label?.dataset ?? {};
  return labels.find((each) => each.kind === kind && each.name === name);
}

const nameOf = (commit: Commit | undefined) => commit?.hash ?? WORKING_TREE;

/** What the graph shows of a commit, for those who cannot see it. */
function describe({ parents }: Commit, { lane }: GraphRow, t: Translate): string {
  const line = t('graph.lane', { number: lane + 1 });
  return parents.length > 1
    ? [line, t('graph.merge', { count: parents.length })].join(t('list.separator'))
    : line;
}

/** Only two rows can be selected: Shift goes from one to the other, without those between them. */
function gestureOf({ shiftKey, ctrlKey, metaKey }: MouseEvent): Gesture {
  if (shiftKey) return 'extend';
  return ctrlKey || metaKey ? 'toggle' : 'only';
}

interface CommitRowProps {
  commit: Commit;
  t: Translate;
  dates: Dates;
}

function CommitRow({ commit, t, dates }: CommitRowProps) {
  // Preact skips what does not change. Otherwise, it would draw every row again on each scroll.
  return useMemo(() => {
    const { hash, subject, labels, author, date } = commit;
    return (
      <>
        <span class="message">
          <bdi class="subject" title={subject}>
            {subject}
          </bdi>
          <Labels labels={labels} t={t} />
        </span>
        <span class="author" title={author}>
          <bdi>{author}</bdi>
        </span>
        <span class="date" title={dates.full(date)}>
          {dates.short(date)}
        </span>
        <code class="hash" dir="ltr">
          {hash.slice(0, 7)}
        </code>
      </>
    );
  }, [commit, t, dates]);
}

/** The list is never taller than the window. */
function useWindowHeight(): number {
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const update = () => setHeight(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return height;
}

/** The browser rounds the position to the pixels of the screen: it can be a little less. */
const findTopRow = (pane: HTMLElement | null) =>
  Math.floor(((pane?.scrollTop ?? 0) + 1) / ROW_HEIGHT);

/** Scrolls as little as possible to show the row, or puts it in the middle when it is far. */
function reveal(pane: HTMLElement, row: number): void {
  const start = row * ROW_HEIGHT;
  const above = pane.scrollTop - start;
  const below = start + ROW_HEIGHT - pane.scrollTop - pane.clientHeight;
  if (Math.max(above, below) > pane.clientHeight) pane.scrollTop = start - pane.clientHeight / 2;
  else if (above > 0) pane.scrollTop -= above;
  else if (below > 0) pane.scrollTop += below;
}
