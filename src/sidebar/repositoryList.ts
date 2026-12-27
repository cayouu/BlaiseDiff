import * as vscode from 'vscode';
import type { Translate } from '../core/i18n.ts';
import { describeHead, nameRepositories, pathOf } from '../git/changes.ts';
import type { GitRepository } from '../git/gitExtension.ts';
import type { GitRepositories } from '../git/repositories.ts';

/** Opens the tab. With the `id` of a repository, opens it on that repository. */
export const OPEN = 'blaisediff.open';

interface Dependencies {
  repositories: GitRepositories;
  t: Translate;
}

/** A repository of the list. The tab knows it by the same `id`. */
export interface Row {
  id: string;
  name: string;
  /** Its branch, or what its detached HEAD is at. */
  place: string;
  /** How far the branch is from the remote one that it follows. */
  gaps: Gap[];
  path: string;
}

/** Commits to push or to pull: `short` is `↑2`, and `long` says it in words. */
interface Gap {
  short: string;
  long: string;
}

/** The message of an empty list, for what VS Code knows of the repositories. */
const emptiness = { unavailable: 'unavailable', loading: 'loading', ready: 'none' } as const;

/**
 * The view of BlaiseDiff in the activity bar: the repositories that are open. Choosing one opens
 * the tab on it, and the tab comes with the list.
 */
export class RepositoryList implements vscode.TreeDataProvider<Row>, vscode.Disposable {
  static readonly viewId = 'blaisediff.repositories';

  readonly #changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.#changed.event;
  readonly #appeared = new vscode.EventEmitter<void>();
  /** The list comes into view: the user chose the icon of BlaiseDiff in the activity bar. */
  readonly onDidAppear = this.#appeared.event;

  readonly #dependencies: Dependencies;
  readonly #view: vscode.TreeView<Row>;
  readonly #subscriptions: vscode.Disposable[];
  /** Each repository tells when its branch changes, and how far it is from the one it follows. */
  readonly #followed = new Map<GitRepository, vscode.Disposable>();
  #rows: readonly Row[] = [];
  #shown = '';

  constructor(dependencies: Dependencies) {
    this.#dependencies = dependencies;
    this.#view = vscode.window.createTreeView(RepositoryList.viewId, { treeDataProvider: this });
    this.#subscriptions = [
      dependencies.repositories.onDidChange(() => this.#update()),
      this.#view.onDidChangeVisibility(({ visible }) => {
        if (visible) this.#appeared.fire();
      }),
    ];
    this.#update();
  }

  get rows(): readonly Row[] {
    return this.#rows;
  }

  /** What the view says when it has no repository to list. */
  get message(): string {
    return this.#view.message ?? '';
  }

  get visible(): boolean {
    return this.#view.visible;
  }

  getChildren(row?: Row): Row[] {
    return row ? [] : [...this.#rows];
  }

  getTreeItem({ id, name, place, gaps, path }: Row): vscode.TreeItem {
    const { t } = this.#dependencies;
    const said = gaps.map(({ long }) => long);
    const item = new vscode.TreeItem(name);
    item.id = id;
    item.description = [place, ...gaps.map(({ short }) => short)].filter(Boolean).join(' ');
    item.tooltip = [path, ...said].join('\n');
    // Without it, a screen reader says the hover only, which starts with the folder.
    const spoken = [name, place, ...said].filter(Boolean);
    item.accessibilityInformation = { label: spoken.join(t('list.separator')) };
    item.iconPath = new vscode.ThemeIcon('repo');
    item.command = { command: OPEN, title: 'BlaiseDiff', arguments: [id] };
    return item;
  }

  dispose(): void {
    for (const subscription of this.#subscriptions) subscription.dispose();
    for (const subscription of this.#followed.values()) subscription.dispose();
    this.#view.dispose();
    this.#changed.dispose();
    this.#appeared.dispose();
  }

  #update(): void {
    const { repositories, t } = this.#dependencies;
    this.#follow(repositories.all);
    const { rows, message } = listRepositories(repositories, t);

    // A repository says that it changed each time VS Code reads it again, whatever it found.
    const shown = JSON.stringify([message, rows]);
    if (shown === this.#shown) return;
    this.#shown = shown;
    this.#rows = rows;
    this.#view.message = message;
    this.#changed.fire();
  }

  #follow(open: readonly GitRepository[]): void {
    for (const [repository, subscription] of this.#followed) {
      if (open.includes(repository)) continue;
      subscription.dispose();
      this.#followed.delete(repository);
    }
    for (const repository of open) {
      if (this.#followed.has(repository)) continue;
      this.#followed.set(
        repository,
        repository.state.onDidChange(() => this.#update()),
      );
    }
  }
}

/** The rows of the list, always in the same order, or else why it has none. */
export function listRepositories(
  repositories: GitRepositories,
  t: Translate,
): { rows: Row[]; message: string } {
  const rows = nameRepositories(repositories.all).flatMap(({ id, name }): Row[] => {
    const repository = repositories.find(id);
    if (!repository) return [];
    return [describeRow(repository, { id, name }, t)];
  });
  const message = rows.length > 0 ? '' : t(`repositories.${emptiness[repositories.status]}`);
  return { rows, message };
}

function describeRow(
  repository: GitRepository,
  { id, name }: Pick<Row, 'id' | 'name'>,
  t: Translate,
): Row {
  const { branch, tag, commit = '', upstream } = describeHead(repository);
  const detachedAt = tag ?? commit.slice(0, 7);
  const place = branch ?? (detachedAt && t('head.detached', { commit: detachedAt }));

  const gaps: Gap[] = [];
  if (upstream && upstream.ahead > 0) {
    const count = upstream.ahead;
    gaps.push({ short: `↑${count}`, long: t('head.ahead', { count, upstream: upstream.name }) });
  }
  if (upstream && upstream.behind > 0) {
    const count = upstream.behind;
    gaps.push({ short: `↓${count}`, long: t('head.behind', { count, upstream: upstream.name }) });
  }
  return { id, name, place, gaps, path: pathOf(repository) };
}
