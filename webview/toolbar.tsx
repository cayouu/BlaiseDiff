import type { Translate } from '../src/core/i18n.ts';
import type { Branch, Repository, WebviewMessage } from '../src/protocol.ts';
import { BranchOptions } from './branches.tsx';
import { Button, Icon } from './controls.tsx';

interface ToolbarProps {
  /** Every open repository. */
  all: readonly { id: string; name: string }[];
  repository: Repository;
  isBusy: boolean;
  /** Missing until the extension reads them. */
  branches: readonly Branch[] | undefined;
  /** The `ref` of the only branch whose commits the list shows. Missing when it shows them all. */
  shown: string | undefined;
  /** Compares the current branch. Missing when there is nothing to compare. */
  onCompare: (() => void) | undefined;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

/** The repository, its branch, and what goes to the remote or comes from it. */
export function Toolbar(props: ToolbarProps) {
  const { all, repository, isBusy, branches = [], shown, onCompare, post, t } = props;
  const { id, branch, commit, hasRemote, operation, upstream } = repository;
  // Until the user finishes what Git started, there is nothing to push or to pull.
  const isStuck = isBusy || operation !== undefined;

  return (
    <header class="toolbar">
      <RepositoryName all={all} id={id} onChoose={(chosen) => post(chosen)} t={t} />
      <Head repository={repository} t={t} />
      <Button title={t('compare.title')} disabled={!onCompare} onPress={() => onCompare?.()}>
        <Icon name="git-compare" /> {t('compare.name')}
      </Button>
      <select
        class="filter"
        aria-label={t('filter.name')}
        title={t('filter.title')}
        value={shown ?? ''}
        onChange={({ currentTarget: { value } }) =>
          post({ type: 'filter', repository: id, branch: value === '' ? undefined : value })
        }
      >
        <option value="">{t('filter.all')}</option>
        <BranchOptions branches={branches} t={t} />
      </select>
      <div class="sync">
        <Button
          title={t('fetch.title')}
          disabled={isBusy || !hasRemote}
          onPress={() => post({ type: 'fetch', repository: id })}
        >
          <Icon name="repo-fetch" /> {t('fetch.name')}
        </Button>
        <Button
          title={t('pull.title')}
          disabled={isStuck || !upstream}
          onPress={() => post({ type: 'pull', repository: id })}
        >
          <Icon name="repo-pull" /> {t('pull.name')}
        </Button>
        {upstream || branch === undefined ? (
          <Button
            title={t('push.title')}
            disabled={isStuck || !upstream || upstream.ahead === 0}
            onPress={() => post({ type: 'push', repository: id })}
          >
            <Icon name="repo-push" /> {t('push.name')}
          </Button>
        ) : (
          <Button
            title={t('publish.title')}
            disabled={isStuck || commit === undefined}
            onPress={() => post({ type: 'publish', repository: id })}
          >
            <Icon name="cloud-upload" /> {t('publish.name')}
          </Button>
        )}
      </div>
    </header>
  );
}

interface RepositoryNameProps {
  all: ToolbarProps['all'];
  id: string;
  onChoose: (message: WebviewMessage) => void;
  t: Translate;
}

function RepositoryName({ all, id, onChoose, t }: RepositoryNameProps) {
  if (all.length === 1) {
    return (
      <span class="repository">
        <Icon name="repo" label={t('repositories.choose')} /> <bdi>{all[0]?.name}</bdi>
      </span>
    );
  }
  return (
    <select
      aria-label={t('repositories.choose')}
      value={id}
      onChange={({ currentTarget }) => onChoose({ type: 'show', repository: currentTarget.value })}
    >
      {all.map((repository) => (
        <option key={repository.id} value={repository.id}>
          {repository.name}
        </option>
      ))}
    </select>
  );
}

function Head({ repository, t }: { repository: Repository; t: Translate }) {
  const { branch, commit = '', tag, upstream } = repository;
  if (branch === undefined) {
    const place = tag ?? commit.slice(0, 7);
    return (
      <span class="head">
        <Icon name="git-commit" /> {t('head.detached', { commit: place })}
      </span>
    );
  }
  return (
    <span class="head">
      <Icon name="git-branch" label={t('head.branch')} />{' '}
      <bdi dir="ltr" title={t('head.branch')}>
        {branch}
      </bdi>
      {upstream && upstream.ahead > 0 && (
        <Counter
          icon="arrow-up"
          count={upstream.ahead}
          title={t('head.ahead', { count: upstream.ahead, upstream: upstream.name })}
        />
      )}
      {upstream && upstream.behind > 0 && (
        <Counter
          icon="arrow-down"
          count={upstream.behind}
          title={t('head.behind', { count: upstream.behind, upstream: upstream.name })}
        />
      )}
    </span>
  );
}

function Counter({ icon, count, title }: { icon: string; count: number; title: string }) {
  return (
    <span class="counter" role="img" aria-label={title} title={title}>
      <Icon name={icon} />
      {count}
    </span>
  );
}
