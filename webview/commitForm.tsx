import { useLayoutEffect, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { Action, Draft, Repository, WebviewMessage } from '../src/protocol.ts';
import { findChoices } from './commitChoices.ts';
import { Button, Icon } from './controls.tsx';
import { Menu, type Point } from './menu.tsx';

interface CommitFormProps {
  repository: Repository;
  /** Whether the others are merged into the current branch. */
  isBase: boolean;
  /** The commit being written, the last time that something else than this form changed it. */
  draft: Draft;
  /** The action being done, if any. */
  action: Action | undefined;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

export function CommitForm(props: CommitFormProps) {
  const { repository, isBase, draft: received, action, post, t } = props;
  const [draft, setDraft] = useState(received);
  useLayoutEffect(() => setDraft(received), [received]);

  /** Whether a stash also puts the untracked files aside. */
  const [areUntrackedAdded, addUntracked] = useState(false);
  /** Where the menu of the commits that go to the remote is, when it is open. */
  const [menu, openMenu] = useState<Point>();
  const { id, commit: head, groups, operation, upstream } = repository;
  // Git cannot amend a commit while it waits for the user to finish something else.
  const canAmend = head !== undefined && operation === undefined;
  const amend = draft.amend && canAmend;
  const write = (changed: Partial<Draft>) => {
    const next = { ...draft, ...changed };
    setDraft(next);
    post({ type: 'draft', repository: id, draft: next });
  };

  const choices = findChoices(repository, amend);
  const isBlocked = groups.conflicts.length > 0 || operation === 'rebase';
  const isReady = !isBlocked && action === undefined && draft.text.trim() !== '';
  const obstacle = findStashObstacle(repository);
  const canStash = obstacle === undefined;
  const stashable = canStash ? countStashable(repository, areUntrackedAdded) : 0;
  const commit = (all: boolean, push = false) =>
    post({ type: 'commit', repository: id, draft: { ...draft, amend }, all, push });
  const warning = findWarning(repository, isBase, amend, t);

  return (
    <section class="commit" aria-label={t('commit.message')}>
      <textarea
        aria-label={t('commit.message')}
        placeholder={t('commit.placeholder', { shortcut: t('commit.shortcut') })}
        readOnly={action === 'commit' || action === 'stash'}
        value={draft.text}
        onInput={({ currentTarget }) => write({ text: currentTarget.value })}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          if (isReady && choices[0]) commit(choices[0].all);
        }}
      />
      {canAmend && (
        <label>
          <input
            type="checkbox"
            checked={amend}
            onChange={({ currentTarget }) => write({ amend: currentTarget.checked })}
          />{' '}
          {t('commit.amend')}
        </label>
      )}
      {canStash && groups.untracked.length > 0 && (
        <label>
          <input
            type="checkbox"
            checked={areUntrackedAdded}
            onChange={({ currentTarget }) => addUntracked(currentTarget.checked)}
          />{' '}
          {t('stash.untracked')}
        </label>
      )}
      {warning !== undefined && (
        <p id={HINT} class="hint">
          {warning}
        </p>
      )}
      <div class="buttons">
        {(choices.length > 0 ? choices : [nothing]).map(({ label, all, count }, index) => (
          <span key={label} class="split">
            <Button
              class={index === 0 ? 'primary' : 'secondary'}
              disabled={!isReady || choices.length === 0}
              describedBy={warning === undefined ? undefined : HINT}
              onPress={() => commit(all)}
            >
              {t(label, { count })}
            </Button>
            {index === 0 && canPush(repository) && (
              <Button
                class="primary"
                title={t('commit.more')}
                label={t('commit.more')}
                aria-haspopup="menu"
                disabled={!isReady || choices.length === 0}
                onPress={({ currentTarget }) => {
                  const { x, bottom } = (currentTarget as HTMLElement).getBoundingClientRect();
                  openMenu({ x, y: bottom });
                }}
              >
                <Icon name="chevron-down" />
              </Button>
            )}
          </span>
        ))}
        <Button
          class="secondary"
          title={t('stash.title')}
          disabled={action !== undefined || stashable === 0}
          reason={obstacle && t(obstacle)}
          onPress={() =>
            post({
              type: 'stash',
              repository: id,
              // The message of the commit that the user amends is not the one of the stash.
              message: amend ? '' : draft.text,
              includeUntracked: areUntrackedAdded,
            })
          }
        >
          <Icon name="git-stash" /> {t('stash.name', { count: stashable })}
        </Button>
      </div>
      {menu && (
        <Menu
          name={t('commit.more')}
          at={menu}
          sections={[
            {
              items: choices.map(({ label, all, count }) => ({
                name: t(upstream ? 'commit.thenPush' : 'commit.thenPublish', {
                  commit: t(label, { count }),
                }),
                icon: upstream ? 'repo-push' : 'cloud-upload',
                disabled: !isReady,
                onPress: () => commit(all, true),
              })),
            },
          ]}
          onClose={() => openMenu(undefined)}
        />
      )}
    </section>
  );
}

const nothing = { label: 'commit.staged', all: false, count: 0 } as const;

/** Whether the branch can go to the remote right after the commit, which may be what ends a merge. */
const canPush = ({ branch, hasRemote, operation }: Repository): boolean =>
  hasRemote && branch !== undefined && (operation === undefined || operation === 'merge');

/** Why Git cannot put the changes aside, whatever they are. */
function findStashObstacle({ commit, groups, operation }: Repository) {
  if (groups.conflicts.length > 0) return 'stash.conflicts';
  // Git would forget the merge.
  if (operation !== undefined) return 'operation.first';
  // Git needs a commit to go back to.
  if (commit === undefined) return 'stash.noCommit';
  return undefined;
}

/** How many files a stash would put aside. */
function countStashable({ groups }: Repository, areUntrackedAdded: boolean): number {
  const { staged, unstaged, untracked } = groups;
  const files = [...staged, ...unstaged, ...(areUntrackedAdded ? untracked : [])];
  return new Set(files.map(({ path }) => path)).size;
}

/** The `id` of what the user should know before they commit, which the buttons refer to. */
const HINT = 'commit-hint';

/** Why the user cannot commit, or what they should know before. */
function findWarning(
  { branch, commit, groups, operation, upstream }: Repository,
  isBase: boolean,
  amend: boolean,
  t: Translate,
): string | undefined {
  if (operation === 'rebase') return t('commit.rebase');
  if (groups.conflicts.length > 0) return t('commit.conflicts');
  if (amend && upstream?.ahead === 0) {
    return t(isBase ? 'commit.pushedBase' : 'commit.pushed', { upstream: upstream.name });
  }
  if (branch === undefined && commit !== undefined) return t('commit.detached');
  return undefined;
}
