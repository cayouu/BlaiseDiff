import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type {
  Commit,
  CommitDetails,
  ComparedFile,
  Signature,
  WebviewMessage,
} from '../src/protocol.ts';
import { ComparedFiles, Waiting } from './comparedFiles.tsx';
import { Button } from './controls.tsx';
import type { Dates } from './dates.ts';
import { Labels } from './labels.tsx';

interface DetailsProps {
  repository: string;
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
  post: (message: WebviewMessage) => void;
  t: Translate;
  dates: Dates;
}

export const shorten = (hash: string) => hash.slice(0, 7);

/** What a commit changed, and why. */
export function Details(props: DetailsProps) {
  const { repository, hash, commit, details, comparison, failure } = props;
  const { onGoTo, post, t, dates } = props;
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

  return (
    <article class="details">
      <h1 dir="auto">{subject}</h1>
      <Labels labels={commit?.labels ?? []} t={t} />
      <dl>
        <Authors commit={commit} details={details} t={t} dates={dates} />
        <Fact name={t('details.commit')}>
          <code dir="ltr">{hash}</code>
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

function Fact({ name, children }: { name: string; children: ComponentChildren }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

type AuthorsProps = Pick<DetailsProps, 'commit' | 'details' | 't' | 'dates'>;

/** Who wrote the commit and, if it is another person or another day, who applied it. */
function Authors({ commit, details, t, dates }: AuthorsProps) {
  const author =
    details?.author ?? (commit && { name: commit.author, email: '', date: commit.date });
  const committer = details?.committer;
  const isApplied = author && committer && !isSame(author, committer);
  const sign = ({ name, email, date }: Signature) => (
    <>
      <bdi title={email}>{name}</bdi> <span class="date">{dates.full(date)}</span>
    </>
  );
  return (
    <>
      {author && <Fact name={t('details.author')}>{sign(author)}</Fact>}
      {isApplied && <Fact name={t('details.committer')}>{sign(committer)}</Fact>}
    </>
  );
}

const isSame = (one: Signature, other: Signature) =>
  one.name === other.name && one.email === other.email && one.date === other.date;
