import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import {
  WORKING_TREE,
  type Branch,
  type Repository,
  type WebviewMessage,
} from '../src/protocol.ts';
import { CommitList } from './commitList.tsx';
import { chooseRow, compareRows, resolve, type Choice } from './comparison.ts';
import { ComparisonPane } from './comparisonPane.tsx';
import type { Dates } from './dates.ts';
import { Details } from './details.tsx';
import type { Place } from './host.ts';
import { about, type State } from './state.ts';

interface PanesProps {
  repository: Repository;
  state: State;
  place: Place;
  onMove: (changed: Partial<Place>) => void;
  post: (message: WebviewMessage) => void;
  /** What the first row of the list shows: the changes that are not committed. */
  children: ComponentChildren;
  t: Translate;
  dates: Dates;
}

/** The commits of a repository and, beside them, what the selected row is about. */
export function Panes(props: PanesProps) {
  const { repository, state, place, onMove: move, post, children, t, dates } = props;
  const { id, groups } = repository;
  /** Whether the user followed a link to the selected commit. */
  const [isSought, seek] = useState(false);

  const panes = useRef<HTMLElement>(null);

  const { selected, comparison } = place;
  const { commits, graph, isComplete = false } = about(id, state.history) ?? {};
  const branches = about(id, state.branches);
  const choice = useMemo(
    () => findChoice(selected, comparison, branches?.all),
    [selected, comparison, branches],
  );
  /** The row where the user is, and the one that it is compared with. */
  const [index, comparedIndex] = useMemo(() => {
    const { anchor, other } = choice;
    const find = (row: string | undefined) =>
      row === WORKING_TREE
        ? 0
        : (commits?.findIndex(({ hash }) => hash === row) ?? -1) + 1 || undefined;
    return other === undefined ? [find(anchor), undefined] : [find(other), find(anchor)];
  }, [commits, choice]);
  const isUncommitted = selected === undefined && !comparison;
  const files = Object.values(groups).flatMap((group) => group.map(({ path }) => path));
  const failure = about(id, state.commitFailure);
  const details = about(id, state.details)?.details;

  return (
    <main class="panes" ref={panes}>
      <CommitList
        uncommitted={new Set(files).size}
        commits={commits}
        graph={graph}
        isComplete={isComplete}
        failure={about(id, state.historyFailure)?.reason}
        selected={choice.other ?? choice.anchor}
        active={index}
        compared={comparedIndex}
        isSought={isSought}
        top={place.top}
        onSelect={(row, gesture) => {
          seek(false);
          const { anchor, other } = chooseRow(row, gesture, choice);
          move({
            selected: anchor === WORKING_TREE ? undefined : anchor,
            comparison: other === undefined ? undefined : compareRows(anchor, other, commits),
          });
        }}
        onOpen={() => focusBeside(panes.current)}
        onScroll={(top) => move({ top })}
        onMore={(from) => post({ type: 'more', repository: id, from })}
        t={t}
        dates={dates}
      />
      {/* Always there: it holds the message that the user is typing. */}
      <div class="uncommitted" hidden={!isUncommitted}>
        {children}
      </div>
      {comparison && (
        <ComparisonPane
          repository={repository}
          comparison={comparison}
          onChange={(changed) => move({ comparison: changed })}
          branches={branches?.all}
          commits={commits}
          found={about(id, state.fork)}
          answer={about(id, state.files)}
          failure={failure}
          post={post}
          t={t}
        />
      )}
      {selected !== undefined && !comparison && (
        <Details
          key={selected}
          repository={id}
          hash={selected}
          commit={index === undefined ? undefined : commits?.[index - 1]}
          details={details?.hash === selected ? details : undefined}
          comparison={about(id, state.files)}
          failure={failure?.commit === selected ? failure.reason : undefined}
          onGoTo={(parent) => {
            seek(true);
            move({ selected: parent });
          }}
          post={post}
          t={t}
          dates={dates}
        />
      )}
    </main>
  );
}

/** Gives the focus to the files that the pane beside the list shows, or else to what comes first. */
function focusBeside(panes: HTMLElement | null): void {
  const pane = [...(panes?.children ?? [])].find(
    (each) => each instanceof HTMLElement && !each.hidden && !each.classList.contains('history'),
  );
  const file = pane?.querySelector<HTMLElement>('[data-path][tabindex="0"]');
  (file ?? pane?.querySelector<HTMLElement>('button, select, textarea, input'))?.focus();
}

/** The rows that the list shows as selected. */
function findChoice(
  selected: string = WORKING_TREE,
  comparison: Place['comparison'],
  branches: readonly Branch[] = [],
): Choice {
  if (!comparison) return { anchor: selected, other: undefined };
  const before = resolve(comparison.before, branches);
  const after = resolve(comparison.after, branches);
  // The user may have chosen the two sides elsewhere than in the list.
  if (after === undefined || before === after) {
    return { anchor: before ?? selected, other: undefined };
  }
  if (before === undefined) return { anchor: after, other: undefined };
  return selected === after ? { anchor: after, other: before } : { anchor: before, other: after };
}
