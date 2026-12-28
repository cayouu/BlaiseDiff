import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import { clean, everything } from '../src/core/search.ts';
import {
  WORKING_TREE,
  type Branch,
  type Repository,
  type Search,
  type WebviewMessage,
} from '../src/protocol.ts';
import { CommitList } from './commitList.tsx';
import { CommitMenu, type MenuTarget } from './commitMenu.tsx';
import { chooseRow, compareRows, resolve, type Choice } from './comparison.ts';
import { ComparisonPane } from './comparisonPane.tsx';
import type { Dates } from './dates.ts';
import { Details } from './details.tsx';
import type { Place } from './host.ts';
import { isFind } from './keyboard.ts';
import { SearchBar } from './searchBar.tsx';
import { StashDetails, StashList } from './stashes.tsx';
import { about, type State } from './state.ts';

/** How long after the last key the extension looks for what the user typed, in milliseconds. */
const PAUSE = 250;

interface PanesProps {
  repository: Repository;
  state: State;
  place: Place;
  onMove: (changed: Partial<Place>) => void;
  /** What the user changed in their search, and that the list does not have the commits of. */
  asked: Partial<Search> | undefined;
  /** When it changes. Without it, the fields show what the list has the commits of. */
  onAsk: (changed: Partial<Search> | undefined) => void;
  /** Whether an action is running. */
  isBusy: boolean;
  post: (message: WebviewMessage) => void;
  /** What the first row of the list shows: the changes that are not committed. */
  children: ComponentChildren;
  t: Translate;
  dates: Dates;
}

/** The commits of a repository and, beside them, what the selected row is about. */
export function Panes(props: PanesProps) {
  const { repository, state, place, onMove: move, asked, onAsk, isBusy, post } = props;
  const { children, t, dates } = props;
  const { id, groups } = repository;
  /** Whether the user followed a link to the selected commit. */
  const [isSought, seek] = useState(false);
  const [menu, openMenu] = useState<MenuTarget>();

  const panes = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const { selected, comparison } = place;
  const { commits, graph, isComplete = false, search } = about(id, state.history) ?? {};
  const wanted: Search = { ...everything, ...search, ...asked };
  /** Asks for the commits that the user looks for, once these parts of it have changed. */
  const look = (changed: Partial<Search>) =>
    post({ ...wanted, ...changed, type: 'search', repository: id });
  /** Asks for the commits that changed a file, and for all of them. */
  const follow = (path: string) => look({ ...everything, path });
  /** Follows the link to a commit, which may not be loaded. */
  const goTo = (commit: string) => {
    seek(true);
    move({ selected: commit });
  };
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const write = (changed: Partial<Search>, isDone: boolean) => {
    clearTimeout(pause.current);
    onAsk({ ...asked, ...changed });
    if (isDone) look(changed);
    else pause.current = setTimeout(() => look(changed), PAUSE);
  };
  useEffect(() => () => clearTimeout(pause.current), []);
  useEffect(() => {
    // The fields follow the list again, as when the extension itself looks for something else.
    if (asked && isAnswer(search, wanted)) onAsk(undefined);
  }, [asked, search, onAsk]);
  const revealed = about(id, state.revealed)?.commit;
  useEffect(() => {
    // The list reads its commits until it has the one that the user asked for elsewhere.
    if (revealed !== undefined && revealed === selected) seek(true);
  }, [revealed, selected]);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (!isFind(event)) return;
      event.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  const focusList = () => panes.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus();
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
  const stashes = about(id, state.stashes)?.stashes;
  const stash = stashes?.find(({ hash }) => hash === selected);
  /** The last stash that the user selected. */
  const aside = useRef<string>(undefined);
  if (stash) aside.current = stash.hash;
  /** Whether it is gone: Git can still read its commit, which means nothing to the user. */
  const isGone = !stash && selected !== undefined && selected === aside.current;
  useEffect(() => {
    if (!isGone) return;
    move({ selected: undefined });
    if (document.activeElement === document.body) focusList();
  }, [isGone]);
  const files = Object.values(groups).flatMap((group) => group.map(({ path }) => path));
  const failure = about(id, state.commitFailure);
  const details = about(id, state.details)?.details;

  const panel = (
    <main
      class={state.settings.details === 'below' ? 'panes stacked' : 'panes'}
      ref={panes}
      onKeyDown={(event) => {
        // Escape goes back to the list, as Enter leaves it.
        const isBeside = event.target instanceof Element && !event.target.closest('.history');
        if (event.key !== 'Escape' || event.defaultPrevented || !isBeside) return;
        event.preventDefault();
        focusList();
      }}
    >
      <div class="history">
        <SearchBar
          wanted={wanted}
          found={search}
          isBusy={about(id, state.reading) !== undefined}
          onChange={write}
          onLeave={focusList}
          field={field}
          t={t}
        />
        <CommitList
          uncommitted={new Set(files).size}
          commits={commits}
          graph={graph}
          isComplete={isComplete}
          isFiltered={search !== undefined}
          failure={about(id, state.historyFailure)?.reason}
          selected={choice.other ?? choice.anchor}
          active={index}
          compared={comparedIndex}
          // Among the commits that the user looks for, the one of a link may never come.
          isSought={isSought && !search}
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
          onCopy={(commit) => post({ type: 'copy', repository: id, commit })}
          onMenu={(commit, label, at) => openMenu({ commit, label, at })}
          menu={menu?.commit}
          onScroll={(top) => move({ top })}
          onMore={(from) => post({ type: 'more', repository: id, from })}
          t={t}
          dates={dates}
        />
      </div>
      {/* Always there: it holds the message that the user is typing. */}
      <div class="uncommitted" hidden={!isUncommitted}>
        {children}
        <StashList
          repository={repository}
          stashes={stashes ?? []}
          onSelect={(hash) => {
            seek(false);
            move({ selected: hash, comparison: undefined });
            // The button that the user pressed is gone, and the focus with it.
            focusList();
          }}
          onLeave={focusList}
          isBusy={isBusy}
          post={post}
          t={t}
          dates={dates}
        />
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
          onHistory={follow}
          post={post}
          t={t}
        />
      )}
      {stash && !comparison && (
        <StashDetails
          key={stash.hash}
          repository={repository}
          stash={stash}
          comparison={about(id, state.files)}
          failure={failure?.commit === stash.hash ? failure.reason : undefined}
          onHistory={follow}
          onGoTo={goTo}
          isBusy={isBusy}
          post={post}
          t={t}
          dates={dates}
        />
      )}
      {selected !== undefined && !comparison && !stash && !isGone && (
        <Details
          key={selected}
          repository={id}
          head={repository.commit}
          isBusy={isBusy}
          sought={search?.path}
          onSearch={look}
          onHistory={follow}
          hash={selected}
          commit={index === undefined ? undefined : commits?.[index - 1]}
          details={details?.hash === selected ? details : undefined}
          comparison={about(id, state.files)}
          failure={failure?.commit === selected ? failure.reason : undefined}
          onGoTo={goTo}
          onMenu={(at) => openMenu({ commit: selected, at })}
          post={post}
          t={t}
          dates={dates}
        />
      )}
    </main>
  );

  return (
    <>
      {panel}
      {menu && (
        <CommitMenu
          repository={repository}
          target={menu}
          commits={commits}
          selected={choice.anchor}
          compared={choice.other}
          branches={branches?.all}
          base={branches?.base}
          shown={branches?.shown}
          isBusy={isBusy}
          onCompare={(changed, row) => {
            seek(false);
            move({ comparison: changed, ...(row !== undefined && { selected: row }) });
          }}
          onClose={() => openMenu(undefined)}
          post={post}
          t={t}
        />
      )}
    </>
  );
}

/** Whether the list has the commits that the user looks for. */
function isAnswer(found: Search = everything, wanted: Search): boolean {
  // Spaces change nothing to what comes, but the user may be typing after them.
  const isTyped = (['text', 'content'] as const).every(
    (field) => (wanted[field] ?? '') === (found[field] ?? ''),
  );
  return isTyped && JSON.stringify(clean(wanted)) === JSON.stringify(clean(found));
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
