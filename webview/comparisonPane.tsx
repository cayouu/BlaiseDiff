import { useEffect } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import {
  WORKING_TREE,
  type Branch,
  type Commit,
  type ComparedFile,
  type Repository,
  type WebviewMessage,
} from '../src/protocol.ts';
import { BranchOptions } from './branches.tsx';
import { ComparedFiles, Waiting } from './comparedFiles.tsx';
import { resolve, type Comparison } from './comparison.ts';
import { Button, Icon } from './controls.tsx';
import { shorten } from './details.tsx';

interface ComparisonPaneProps {
  repository: Repository;
  comparison: Comparison;
  onChange: (comparison: Comparison) => void;
  /** Missing until the extension reads them. */
  branches: readonly Branch[] | undefined;
  commits: readonly Commit[] | undefined;
  /** The last fork that the extension found, maybe of other commits. */
  found: { one: string; other: string; fork: string | undefined } | undefined;
  /** The last files that the extension compared, maybe of other commits. */
  answer: { before: string | undefined; after: string; files: ComparedFile[] } | undefined;
  /** The last commit that Git could not read, and what it said. */
  failure: { commit: string | undefined; reason: string } | undefined;
  /** When the user asks for the commits that changed a file. */
  onHistory: (path: string) => void;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

/** The files that differ between two branches, two commits, or one of them and the disk. */
export function ComparisonPane(props: ComparisonPaneProps) {
  const { repository, comparison, onChange, branches = [], commits, post, t } = props;
  const { found, answer, failure, onHistory } = props;
  const { id } = repository;
  const { sinceFork } = comparison;
  const before = resolve(comparison.before, branches);
  const after = resolve(comparison.after, branches);

  /** The commit whose history tells where `before` diverged. */
  const tip = after === WORKING_TREE ? repository.commit : after;
  useEffect(() => {
    if (!sinceFork || before === undefined || tip === undefined) return;
    post({ type: 'findFork', repository: id, one: before, other: tip });
  }, [post, id, sinceFork, before, tip]);
  const isFound = sinceFork && found?.one === before && found?.other === tip;
  const fork = isFound ? found?.fork : undefined;
  /** Where the comparison starts. Without any common ancestor, the two sides as they are. */
  const start = !sinceFork || isFound ? (fork ?? before) : undefined;

  // Each time that VS Code looks at the files on the disk, the repository is a new object.
  const disk = after === WORKING_TREE ? repository : undefined;
  useEffect(() => {
    if (start === undefined || after === undefined) return;
    post({ type: 'compare', repository: id, before: start, after });
  }, [post, id, start, after, disk]);

  const nameOf = (side: string) => {
    if (side === WORKING_TREE) return t('comparison.workingTree');
    const branch = branches.find(({ ref }) => ref === side);
    return (
      branch?.name ??
      (side.startsWith('refs/') ? side.split('/').slice(2).join('/') : shorten(side))
    );
  };
  const names = { before: nameOf(comparison.before), after: nameOf(comparison.after) };
  const isGone = props.branches !== undefined && (before === undefined || after === undefined);
  const isCompared = start !== undefined && answer?.before === start && answer.after === after;
  const compared = { repository: id, before: start, after: answer?.after ?? '' };
  const reason = [before, start, tip].includes(failure?.commit) ? failure?.reason : undefined;

  const choose = (side: 'before' | 'after') => (
    <label>
      {t(`comparison.${side}`)}
      <SideList
        side={comparison[side]}
        name={names[side]}
        withDisk={side === 'after'}
        branches={branches}
        commits={commits}
        onChoose={(chosen) => onChange({ ...comparison, [side]: chosen })}
        t={t}
      />
    </label>
  );

  return (
    <article class="details comparison">
      <h1>{t('comparison.title')}</h1>
      <div class="sides">
        {choose('before')}
        <Button
          class="icon"
          title={t('comparison.swap')}
          label={t('comparison.swap')}
          disabled={comparison.after === WORKING_TREE}
          onPress={() =>
            onChange({ before: comparison.after, after: comparison.before, sinceFork })
          }
        >
          <Icon name="arrow-swap" />
        </Button>
        {choose('after')}
      </div>
      <label class="option">
        <input
          type="checkbox"
          checked={sinceFork}
          onChange={({ currentTarget }) =>
            onChange({ ...comparison, sinceFork: currentTarget.checked })
          }
        />{' '}
        {t('comparison.sinceFork')}
      </label>
      {isFound && (
        <p class="hint">
          {fork === undefined
            ? t('comparison.noFork')
            : t('comparison.fork', { commit: shorten(fork) })}
        </p>
      )}
      {isGone && <p role="alert">{t('comparison.gone')}</p>}
      {isCompared && (
        <ComparedFiles
          key={`${start} ${after}`}
          files={answer.files}
          after={answer.after}
          // Since the common ancestor, that one is what the files are compared with.
          names={{ ...names, before: fork === undefined ? names.before : shorten(fork) }}
          onHistory={onHistory}
          onRestore={(path, name) => post({ type: 'restoreFile', ...compared, path, name })}
          onOpen={(path, pin) => post({ type: 'openDiff', ...compared, path, names, pin })}
          onOpenAll={() =>
            post({
              type: 'openAll',
              ...compared,
              title: `${names.before} ↔ ${names.after}`,
            })
          }
          t={t}
        />
      )}
      {!isCompared && !isGone && <Waiting failure={reason} t={t} />}
    </article>
  );
}

interface SideListProps {
  side: string;
  name: string;
  /** Whether the files on the disk can be chosen. */
  withDisk: boolean;
  branches: readonly Branch[];
  commits: readonly Commit[] | undefined;
  onChoose: (side: string) => void;
  t: Translate;
}

/** The branches, and the commit that the user chose in the list of the commits. */
function SideList({ side, name, withDisk, branches, commits, onChoose, t }: SideListProps) {
  const isListed = side === WORKING_TREE || branches.some(({ ref }) => ref === side);
  const subject = commits?.find(({ hash }) => hash === side)?.subject ?? '';
  return (
    <select value={side} onChange={({ currentTarget }) => onChoose(currentTarget.value)}>
      {!isListed && <option value={side}>{`${name} ${subject}`.trim()}</option>}
      {withDisk && <option value={WORKING_TREE}>{t('comparison.workingTree')}</option>}
      <BranchOptions branches={branches} t={t} />
    </select>
  );
}
