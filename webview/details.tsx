import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type {
  Commit,
  CommitDetails,
  ComparedFile,
  Search,
  Signature,
  WebviewMessage,
} from '../src/protocol.ts';
import { ComparedFiles, Waiting } from './comparedFiles.tsx';
import { Button, Icon } from './controls.tsx';
import { isCheckedOut } from './commitMenu.tsx';
import type { Dates } from './dates.ts';
import { Labels } from './labels.tsx';
import type { Point } from './menu.tsx';

interface DetailsProps {
  repository: string;
  /** The current commit. Missing before the first one. */
  head: string | undefined;
  /** Whether an action is running. */
  isBusy: boolean;
  /** The file whose history the list shows, if any: the one that the user wants to see first. */
  sought: string | undefined;
  /** When the user looks for other commits: these parts of what they look for change. */
  onSearch: (changed: Partial<Search>) => void;
  /** When the user asks for the commits that changed a file. */
  onHistory: (path: string) => void;
  hash: string;
  /** What the list shows of the commit, if it is loaded. */
  commit: Commit | undefined;
  /** Missing until the extension reads it. */
  details: CommitDetails | undefined;
  /** The last one that the extension made, maybe of other commits. */
  comparison: { before: string | undefined; after: string; files: ComparedFile[] } | undefined;
  /** What Git said if it could not read the commit. */
  failure: string | undefined;
  /** When the user follows the link to a parent. */
  onGoTo: (parent: string) => void;
  /** When the user asks for all that they can do about the commit. */
  onMenu: (at: Point) => void;
  post: (message: WebviewMessage) => void;
  t: Translate;
  dates: Dates;
}

export const shorten = (hash: string) => hash.slice(0, 7);

/** What a commit changed, and why. */
export function Details(props: DetailsProps) {
  const { repository, head, isBusy, sought, hash, commit, details, comparison, failure } = props;
  const { onSearch, onHistory, onGoTo, onMenu, post, t, dates } = props;
  const { subject = '', parents } = details ?? commit ?? {};
  /** The parent that the user chose to compare a merge with, instead of the first one. */
  const [chosen, choose] = useState<string>();
  const before = chosen ?? parents?.[0];
  const areParentsKnown = parents !== undefined;

  useEffect(() => post({ type: 'inspect', repository, commit: hash }), [post, repository, hash]);
  useEffect(() => {
    if (areParentsKnown) post({ type: 'compare', repository, before, after: hash });
  }, [post, repository, areParentsKnown, before, hash]);

  const isCompared = comparison?.after === hash && comparison.before === before;
  const comparedTo = { repository, before, after: hash };
  const names = { before: undefined, after: shorten(hash) };
  const isCurrent = isCheckedOut(hash, head, commit?.labels);
  const copy = t('copy.title');

  return (
    <article class="details">
      <h1 dir="auto">{subject}</h1>
      <Labels labels={commit?.labels ?? []} t={t} />
      <dl>
        <Authors
          commit={commit}
          details={details}
          onSearch={(author) => onSearch({ author })}
          t={t}
          dates={dates}
        />
        <Fact name={t('details.commit')}>
          <code dir="ltr">{hash}</code>
          <Button
            class="icon"
            title={copy}
            label={copy}
            onPress={() => post({ type: 'copy', repository, commit: hash })}
          >
            <Icon name="copy" />
          </Button>
        </Fact>
        {parents && parents.length > 0 && (
          <Fact name={t('details.parents', { count: parents.length })}>
            {parents.map((parent) => (
              <Button
                key={parent}
                class="link"
                title={t('details.goToParent')}
                onPress={() => onGoTo(parent)}
              >
                <code dir="ltr">{shorten(parent)}</code>
              </Button>
            ))}
          </Fact>
        )}
      </dl>
      {details && details.body !== '' && (
        <p class="message" dir="auto">
          {details.body}
        </p>
      )}
      <div class="buttons">
        <Button
          class="secondary"
          title={t(isCurrent ? 'checkout.current' : 'checkout.title')}
          disabled={isBusy || isCurrent}
          onPress={() => post({ type: 'checkout', repository, commit: hash })}
        >
          <Icon name="target" /> {t('checkout.name')}
        </Button>
        <Button
          class="secondary"
          title={t('branch.title')}
          disabled={isBusy}
          onPress={() => post({ type: 'createBranch', repository, commit: hash })}
        >
          <Icon name="git-branch-create" /> {t('branch.name')}
        </Button>
        <Button
          class="secondary"
          title={t('menu.title')}
          label={t('menu.title')}
          aria-haspopup="menu"
          onPress={({ currentTarget }) => {
            const { x, bottom } = (currentTarget as HTMLElement).getBoundingClientRect();
            onMenu({ x, y: bottom });
          }}
        >
          <Icon name="ellipsis" />
        </Button>
      </div>
      {parents && parents.length > 1 && (
        <select
          aria-label={t('details.parents', { count: parents.length })}
          value={before}
          onChange={({ currentTarget }) => choose(currentTarget.value)}
        >
          {parents.map((parent, index) => (
            <option key={parent} value={parent}>
              {t('files.parent', { number: index + 1, commit: shorten(parent) })}
            </option>
          ))}
        </select>
      )}
      {isCompared && (
        <ComparedFiles
          key={before}
          files={comparison.files}
          after={hash}
          names={{ before: shorten(before ?? ''), after: shorten(hash) }}
          first={sought}
          onHistory={onHistory}
          onRestore={(path, name) => post({ type: 'restoreFile', ...comparedTo, path, name })}
          onOpen={(path, pin) => post({ type: 'openDiff', ...comparedTo, path, names, pin })}
          onOpenAll={() =>
            post({ type: 'openAll', ...comparedTo, title: `${shorten(hash)} ${subject}` })
          }
          t={t}
        />
      )}
      {(!details || !isCompared) && <Waiting failure={failure} t={t} />}
    </article>
  );
}

/** A line about a commit: what it is, then what it says. */
export function Fact({ name, children }: { name: string; children: ComponentChildren }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

interface AuthorsProps extends Pick<DetailsProps, 'commit' | 'details' | 't' | 'dates'> {
  /** When the user looks for the commits of the author. */
  onSearch: (author: string) => void;
}

/** Who wrote the commit and, if it is another person or another day, who applied it. */
function Authors({ commit, details, onSearch, t, dates }: AuthorsProps) {
  const author =
    details?.author ?? (commit && { name: commit.author, email: '', date: commit.date });
  const committer = details?.committer;
  const isApplied = author && committer && !isSame(author, committer);
  const sign = ({ name, email, date }: Signature) => (
    <>
      <bdi title={email}>{name}</bdi> <span class="date">{dates.full(date)}</span>
    </>
  );
  const find = t('search.byAuthor');
  return (
    <>
      {author && (
        <Fact name={t('details.author')}>
          {sign(author)}
          <Button class="icon" title={find} label={find} onPress={() => onSearch(author.name)}>
            <Icon name="filter" />
          </Button>
        </Fact>
      )}
      {isApplied && <Fact name={t('details.committer')}>{sign(committer)}</Fact>}
    </>
  );
}

const isSame = (one: Signature, other: Signature) =>
  one.name === other.name && one.email === other.email && one.date === other.date;
