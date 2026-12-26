import type { Translate } from '../src/core/i18n.ts';
import {
  WORKING_TREE,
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
  const sections =
    target.label && isRef(target.label)
      ? [describeRef(target.label, props)]
      : [
          ...(isStash ? describeStash(props) : describeCommit(props, labels)),
          // The keyboard goes to a commit, and not to each of its branches: they all come here.
          ...labels.filter(isRef).map((label) => describeRef(label, props)),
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
    { items: [...describeComparisons(props), describeCopy(props)] },
  ];
}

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
  const { repository, shown, isBusy, onCompare, post, t } = props;
  const { id } = repository;
  const ref = `${folders[kind]}/${name}`;
  const items: MenuItem[] = [];
  const { branch, commit = '', operation } = repository;
  if (kind === 'branch' || kind === 'remoteBranch') {
    items.push({
      name: t('checkout.name'),
      icon: 'target',
      disabled: isBusy,
      onPress: () => post({ type: 'checkoutBranch', repository: id, branch: ref }),
    });
    const head = branch ?? commit.slice(0, 7);
    items.push({
      name: t('merge.name', { into: head }),
      icon: 'git-merge',
      disabled: isBusy || commit === '' || operation !== undefined,
      reason: operation && t('operation.first'),
      onPress: () => post({ type: 'merge', repository: id, ref }),
    });
    const current = branch === undefined ? commit : `refs/heads/${branch}`;
    items.push({
      name: t('menu.compareWith', { name: head }),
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
  if (kind === 'tag' || kind === 'branch') {
    const type = kind === 'tag' ? 'deleteTag' : 'deleteBranch';
    items.push({
      name: t(`${type}.name`),
      icon: 'trash',
      disabled: isBusy,
      onPress: () => post({ type, repository: id, ref }),
    });
  }
  return { heading: { icon: labelIcons[kind], kind: t(`label.${kind}`), name }, items };
}
