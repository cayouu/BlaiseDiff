import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { Repository } from '../src/protocol.ts';
import { CommitList } from './commitList.tsx';
import type { Dates } from './dates.ts';
import { Details } from './details.tsx';
import type { Host, Place } from './host.ts';
import { about, type State } from './state.ts';

interface PanesProps {
  repository: Repository;
  state: State;
  host: Host;
  /** What the first row of the list shows: the changes that are not committed. */
  children: ComponentChildren;
  t: Translate;
  dates: Dates;
}

/** The commits of a repository and, beside them, what the selected row is about. */
export function Panes({ repository: { id, groups }, state, host, children, t, dates }: PanesProps) {
  const [place, setPlace] = useState<Place>(
    () => about(id, host.readPlace()) ?? { repository: id, selected: undefined, top: undefined },
  );
  const move = (changed: Partial<Place>) => {
    const next = { ...place, ...changed };
    setPlace(next);
    host.keepPlace(next);
  };
  /** Whether the user followed a link to the selected commit. */
  const [isSought, seek] = useState(false);

  const { selected } = place;
  const { commits, isComplete = false } = about(id, state.history) ?? {};
  const index = useMemo(
    () => commits?.findIndex(({ hash }) => hash === selected) ?? -1,
    [commits, selected],
  );
  const isUncommitted = selected === undefined;
  const files = Object.values(groups).flatMap((group) => group.map(({ path }) => path));
  const failure = about(id, state.commitFailure);
  const details = about(id, state.details)?.details;
  const { post } = host;

  return (
    <main class="panes">
      <CommitList
        uncommitted={new Set(files).size}
        commits={commits}
        isComplete={isComplete}
        failure={about(id, state.historyFailure)?.reason}
        selected={selected}
        active={isUncommitted ? 0 : index < 0 ? undefined : index + 1}
        isSought={isSought}
        top={place.top}
        onSelect={(commit) => {
          seek(false);
          move({ selected: commit });
        }}
        onScroll={(top) => move({ top })}
        onMore={(from) => post({ type: 'more', repository: id, from })}
        t={t}
        dates={dates}
      />
      {/* Always there: it holds the message that the user is typing. */}
      <div class="uncommitted" hidden={!isUncommitted}>
        {children}
      </div>
      {!isUncommitted && (
        <Details
          key={selected}
          repository={id}
          hash={selected}
          commit={commits?.[index]}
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
