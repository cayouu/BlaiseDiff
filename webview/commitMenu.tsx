import { isRemoteBase } from '../src/core/branches.ts';
import { nameOf, type Host } from '../src/core/hosts.ts';
import type { Translate } from '../src/core/i18n.ts';
import {
  WORKING_TREE,
  type Branch,
  type Commit,
  type Label,
  type Repository,
  type WebviewMessage,
} from '../src/protocol.ts';
import { compareRows, type Comparison } from './comparison.ts';
import { labelIcons } from './labels.tsx';
import { Menu, type MenuItem, type MenuSection, type Point } from './menu.tsx';
import { describeCommands } from './stashes.tsx';

/** What the user asked a menu about. */
export interface MenuTarget {
  commit: string;
  /** The only branch or tag of the commit that it is about, if the user chose one. */
  label?: Label | undefined;
  at: Point;
}

/** What the user can do about a commit, a branch, a tag or a stash. */
interface CommitMenuProps {
  repository: Repository;
  target: MenuTarget;
  /** Missing when nothing is loaded yet. */
  commits: readonly Commit[] | undefined;
  /** The selected row: a commit, or `WORKING_TREE` for the uncommitted changes. */
  selected: string;
  /** The other selected row, when the user compares two of them. */
  compared: string | undefined;
  /** Missing when nothing is loaded yet. */
  branches: readonly Branch[] | undefined;
  /** The full name of the branch that the others are merged into, if there is one. */
  base: string | undefined;
  /** The full name of the only branch whose commits the list shows, if any. */
  shown: string | undefined;
  /** Whether an action is running. */
  isBusy: boolean;
  /** When the user compares two rows, of which `selected` stays, or else two branches. */
  onCompare: (comparison: Comparison, selected?: string) => void;
  onClose: () => void;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

export function CommitMenu(props: CommitMenuProps) {
  const { target, commits, onClose, t } = props;
  const commit = commits?.find(({ hash }) => hash === target.commit);
  const labels = commit?.labels ?? [];
  const isStash = labels.some(({ kind }) => kind === 'stash');
  // The keyboard goes to a commit, and not to each of its branches: they all come here.
  const refs = target.label && isRef(target.label) ? [target.label] : labels.filter(isRef);
  const about = isStash ? describeStash(props) : describeCommit(props, labels);
  const sections = [
    ...(target.label && isRef(target.label) ? [] : about),
    ...refs.map((label) => describeRef(label, props)),
    // Next to what deletes a single one.
    ...(refs.some(({ kind }) => folders[kind] === 'refs/heads') ? [describeCleanUp(props)] : []),
  ];
  return (
    <Menu
      name={t('menu.name', { commit: target.commit.slice(0, 7) })}
      at={target.at}
      sections={sections}
      onClose={onClose}
    />
  );
}

/** HEAD can still move to a branch that is on its commit. */
export function isCheckedOut(
  commit: string,
  head: string | undefined,
  labels: readonly Label[] = [],
): boolean {
  return (
    commit === head && !labels.some(({ kind }) => kind === 'branch' || kind === 'remoteBranch')
  );
}

function describeCommit(props: CommitMenuProps, labels: readonly Label[]): MenuSection[] {
  const { repository, target, isBusy, post, t } = props;
  const { commit } = target;
  const { id } = repository;
  const isCurrent = isCheckedOut(commit, repository.commit, labels);
  return [
    {
      items: [
        {
          name: t('checkout.name'),
          icon: 'target',
          disabled: isBusy || isCurrent,
          reason: isCurrent ? t('checkout.current') : undefined,
          onPress: () => post({ type: 'checkout', repository: id, commit }),
        },
        {
          name: t('branch.name'),
          icon: 'git-branch-create',
          disabled: isBusy,
          onPress: () => post({ type: 'createBranch', repository: id, commit }),
        },
        {
          name: t('tag.name'),
          icon: 'tag',
          disabled: isBusy,
          onPress: () => post({ type: 'createTag', repository: id, commit }),
        },
      ],
    },
    { items: describeChanges(props) },
    {
      items: [
        ...describeComparisons(props),
        describeCopy(props),
        ...(repository.host
          ? [
              {
                name: t('host.open', { host: nameOf(repository.host) }),
                icon: hostIcons[repository.host],
                onPress: () => post({ type: 'openOnHost', repository: id, commit }),
              },
            ]
          : []),
      ],
    },
  ];
}

/** VS Code only has the logos of two of them. */
const hostIcons: Readonly<Record<Host, string>> = {
  azure: 'azure-devops',
  bitbucket: 'link-external',
  gitee: 'link-external',
  github: 'github',
  gitlab: 'link-external',
};

/** What applies a commit again, undoes it, or moves the current branch to it. */
function describeChanges(props: CommitMenuProps): MenuItem[] {
  const { repository, target, commits, selected, compared, isBusy, post, t } = props;
  const { commit } = target;
  const { id } = repository;
  const obstacle = findObstacle(repository);
  const into = nameHead(repository);
  const isMerge = (hash: string) =>
    (commits?.find((each) => each.hash === hash)?.parents.length ?? 0) > 1;
  /** Git would have to know which parent of a merge to compare it with. */
  const describe = (item: Omit<MenuItem, 'disabled' | 'reason'>, ...replayed: string[]) => {
    const reason = obstacle ?? (replayed.some(isMerge) ? 'menu.mergeCommit' : undefined);
    return { ...item, disabled: isBusy || reason !== undefined, reason: reason && t(reason) };
  };

  const both = [selected, compared];
  const other = both.includes(commit) ? both.find((row) => row !== commit) : undefined;
  return [
    describe(
      {
        name: t('pick.name', { into }),
        icon: 'git-commit',
        onPress: () => post({ type: 'cherryPick', repository: id, commit, other: undefined }),
      },
      commit,
    ),
    ...(other === undefined || other === WORKING_TREE
      ? []
      : [
          describe(
            {
              name: t('pick.selected', { into }),
              icon: 'git-commit',
              onPress: () => post({ type: 'cherryPick', repository: id, commit, other }),
            },
            commit,
            other,
          ),
        ]),
    describe(
      {
        name: t('revert.name'),
        icon: 'discard',
        onPress: () => post({ type: 'revert', repository: id, commit }),
      },
      commit,
    ),
    {
      ...describeRebase(props, commit),
      name: t('rebase.ontoCommit', { name: into }),
    },
    describe({
      name: t('reset.name', { name: into }),
      icon: 'debug-restart',
      onPress: () => post({ type: 'reset', repository: id, commit }),
    }),
  ];
}

/** What moves the commits of the current branch onto this commit or this branch. */
function describeRebase(
  { repository, isBusy, post, t }: CommitMenuProps,
  onto: string,
): Omit<MenuItem, 'name'> {
  const { id, branch, commit } = repository;
  const isThere = onto === commit ? 'checkout.current' : undefined;
  const reason = findObstacle(repository) ?? (branch === undefined ? 'rebase.detached' : isThere);
  return {
    icon: 'git-branch-changes',
    disabled: isBusy || reason !== undefined,
    reason: reason && t(reason),
    onPress: () => post({ type: 'rebase', repository: id, onto }),
  };
}

/** Why Git cannot start anything else for now. */
function findObstacle({ operation, groups }: Repository) {
  if (operation !== undefined) return 'operation.first';
  if (groups.conflicts.length > 0) return 'stash.conflicts';
  return undefined;
}

/** The current branch or, when HEAD is detached, the current commit. */
const nameHead = ({ branch, commit = '' }: Repository) => branch ?? commit.slice(0, 7);

function describeStash(props: CommitMenuProps): MenuSection[] {
  const { repository, target, isBusy, post, t } = props;
  return [
    {
      items: describeCommands(repository, isBusy, t).map(({ type, ...item }) => ({
        ...item,
        onPress: () => post({ type, repository: repository.id, stash: target.commit }),
      })),
    },
    { items: [...describeComparisons(props), describeCopy(props)] },
  ];
}

/** With the files on the disk and, if it is another commit, with the selected one. */
function describeComparisons(props: CommitMenuProps): MenuItem[] {
  const { target, commits, selected, onCompare, t } = props;
  const { commit } = target;
  const compareWith = (row: string, name: string): MenuItem => ({
    name,
    icon: 'git-compare',
    onPress: () =>
      onCompare(compareRows(row, commit, commits), row === WORKING_TREE ? commit : row),
  });
  const others =
    selected === commit || selected === WORKING_TREE
      ? []
      : [compareWith(selected, t('menu.compareWith', { name: selected.slice(0, 7) }))];
  return [compareWith(WORKING_TREE, t('menu.compareWithFiles')), ...others];
}

const describeCopy = ({ repository, target, post, t }: CommitMenuProps): MenuItem => ({
  name: t('copy.title'),
  icon: 'copy',
  onPress: () => post({ type: 'copy', repository: repository.id, commit: target.commit }),
});

/** What deletes the branches that the user no longer needs, whichever one the menu is about. */
function describeCleanUp({ repository, base, isBusy, post, t }: CommitMenuProps): MenuSection {
  const isFirst = repository.operation !== undefined ? 'operation.first' : undefined;
  const reason = isFirst ?? (base === undefined ? 'cleanUp.noBase' : undefined);
  const item: MenuItem = {
    name: t('cleanUp.name'),
    icon: 'clear-all',
    disabled: isBusy || reason !== undefined,
    reason: reason && t(reason),
    onPress: () => post({ type: 'cleanUp', repository: repository.id }),
  };
  return { items: [item] };
}

/** Where Git keeps the branches and the tags. */
const folders = {
  currentBranch: 'refs/heads',
  branch: 'refs/heads',
  remoteBranch: 'refs/remotes',
  tag: 'refs/tags',
} as const;

interface RefLabel extends Label {
  kind: keyof typeof folders;
}

/** Whether a label is a branch or a tag. */
const isRef = (label: Label): label is RefLabel => Object.hasOwn(folders, label.kind);

function describeRef({ kind, name }: RefLabel, props: CommitMenuProps): MenuSection {
  const { repository, branches = [], base, shown, isBusy, onCompare, post, t } = props;
  const { id } = repository;
  const ref = `${folders[kind]}/${name}`;
  const items: MenuItem[] = [];
  const { branch, commit = '' } = repository;
  if (kind === 'branch' || kind === 'remoteBranch') {
    items.push({
      name: t('checkout.name'),
      icon: 'target',
      disabled: isBusy,
      onPress: () => post({ type: 'checkoutBranch', repository: id, branch: ref }),
    });
    const obstacle = findObstacle(repository);
    items.push({
      name: t('merge.name', { into: nameHead(repository) }),
      icon: 'git-merge',
      disabled: isBusy || commit === '' || obstacle !== undefined,
      reason: obstacle && t(obstacle),
      onPress: () => post({ type: 'merge', repository: id, ref }),
    });
    items.push({
      ...describeRebase(props, ref),
      name: t('rebase.name', { name: nameHead(repository), onto: name }),
    });
    const current = branch === undefined ? commit : `refs/heads/${branch}`;
    items.push({
      name: t('menu.compareWith', { name: nameHead(repository) }),
      icon: 'git-compare',
      disabled: commit === '',
      // What the branch brings since it left the current one, as in a pull request.
      onPress: () => onCompare({ before: current, after: ref, sinceFork: true }),
    });
  }
  if (kind !== 'tag') {
    const isOnly = shown === ref;
    items.push({
      name: t(isOnly ? 'menu.showAll' : 'menu.showOnly'),
      icon: 'filter',
      onPress: () => post({ type: 'filter', repository: id, branch: isOnly ? undefined : ref }),
    });
  }
  items.push({
    name: t('menu.copyName'),
    icon: 'copy',
    onPress: () => post({ type: 'copyName', repository: id, ref }),
  });
  if (kind === 'tag' && repository.hasRemote) {
    items.push({
      name: t('pushTag.name'),
      icon: 'repo-push',
      disabled: isBusy,
      onPress: () => post({ type: 'pushTag', repository: id, ref }),
    });
  }
  if (kind === 'currentBranch' || kind === 'branch') {
    // Git refuses it for the branch that it rebases, and the page does not know which one it is.
    const isMoving = repository.operation === 'rebase';
    items.push({
      name: t('renameBranch.name'),
      icon: 'edit',
      disabled: isBusy || isMoving,
      reason: isMoving ? t('operation.first') : undefined,
      onPress: () => post({ type: 'renameBranch', repository: id, ref }),
    });
  }
  if (kind === 'remoteBranch') {
    const isBase = isRemoteBase(ref, base, branches);
    items.push({
      name: t('deleteRemoteBranch.name'),
      icon: 'trash',
      disabled: isBusy || isBase,
      reason: isBase ? t('deleteRemoteBranch.base') : undefined,
      onPress: () => post({ type: 'deleteRemoteBranch', repository: id, ref }),
    });
  } else {
    const type = kind === 'tag' ? 'deleteTag' : 'deleteBranch';
    const isCurrent = kind === 'currentBranch';
    items.push({
      name: t(`${type}.name`),
      icon: 'trash',
      disabled: isBusy || isCurrent,
      reason: isCurrent ? t('deleteBranch.current') : undefined,
      onPress: () => post({ type, repository: id, ref }),
    });
  }
  return { heading: { icon: labelIcons[kind], kind: t(`label.${kind}`), name }, items };
}
