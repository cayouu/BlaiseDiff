/** What the user can do to a repository from the tab, with the questions that it raises. */
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { parseRefs, REF_FORMAT, type Ref } from '../core/history.ts';
import type { Translate } from '../core/i18n.ts';
import type { Draft } from '../protocol.ts';
import { GitStatus, type GitChange, type GitRepository } from './gitExtension.ts';
import { areDivergent, hasConflicts } from './problems.ts';
import type { Git } from './run.ts';

type Changes = readonly GitChange[];

export async function stage(
  repository: GitRepository,
  changes: Changes,
  t: Translate,
): Promise<void> {
  if (changes.length === 0) return; // Git would stage everything.
  const unwanted = await chooseDeletions(changes, t);
  if (!unwanted || !(await acceptMarkers(changes, t))) return;
  // Not before the last question: until then, the user can give up.
  for (const file of unwanted) await vscode.workspace.fs.delete(file);
  await repository.add(pathsOf(changes));
}

export async function unstage(repository: GitRepository, changes: Changes): Promise<void> {
  if (changes.length === 0) return; // Git would unstage everything.
  // Without its old path, a renamed file would still be staged as deleted.
  const renamed = changes.filter(({ status }) => status === GitStatus.INDEX_RENAMED);
  const oldPaths = renamed.map(({ originalUri }) => originalUri.fsPath);
  await repository.revert([...pathsOf(changes), ...oldPaths]);
}

export async function discard(
  repository: GitRepository,
  changes: Changes,
  t: Translate,
): Promise<void> {
  // To bring back deleted files loses nothing.
  const isHarmless = changes.every(({ status }) => status === GitStatus.DELETED);
  if (isHarmless || (await confirmLoss(changes, t))) await repository.clean(pathsOf(changes));
}

export async function commit(
  repository: GitRepository,
  { text, amend }: Draft,
  all: boolean,
  t: Translate,
): Promise<void> {
  if (!(await acceptBranch(repository, t)) || !(await saveFiles(repository, all, t))) return;

  const settings = settingsOf(repository);
  // The tab does not show the untracked files that the user hides.
  const everything = settings.get('untrackedChanges') === 'hidden' ? 'tracked' : true;
  await repository.commit(text, {
    all: all && everything,
    amend,
    signoff: settings.get('alwaysSignOff', false),
    signCommit: settings.get<boolean>('enableCommitSigning') === true || undefined,
  });
}

export async function pull(repository: GitRepository, t: Translate): Promise<void> {
  try {
    await repository.pull();
  } catch (error) {
    // The tab shows the conflicts, and what to do with them.
    if (hasConflicts(error)) return;
    if (!areDivergent(error)) throw error;
    if (await chooseReconciliation(repository, t)) await pull(repository, t);
  }
}

export async function push(repository: GitRepository): Promise<void> {
  const { HEAD } = repository.state;
  if (HEAD?.name === undefined || HEAD.upstream === undefined) return;
  await repository.push(HEAD.upstream.remote, `${HEAD.name}:${HEAD.upstream.name}`);
}

/** Creates on a remote the branch that the current one will follow. */
export async function publish(repository: GitRepository, t: Translate): Promise<void> {
  const { HEAD, remotes } = repository.state;
  if (HEAD?.name === undefined) return;
  if (remotes.length === 0) {
    // VS Code can create the remote repository, on GitHub for instance.
    await vscode.commands.executeCommand('git.publish', repository);
    return;
  }

  const remote =
    remotes.length === 1
      ? remotes[0]?.name
      : await vscode.window
          .showQuickPick(
            remotes.map(({ name, pushUrl = '' }) => ({ label: name, description: pushUrl })),
            { placeHolder: t('publish.question', { branch: HEAD.name }) },
          )
          .then((picked) => picked?.label);
  if (remote !== undefined) await repository.push(remote, HEAD.name, true);
}

/** What a checkout can move HEAD to. */
interface Target extends vscode.QuickPickItem {
  go: () => Promise<void>;
}

/**
 * Moves HEAD to a branch that is on a commit, or else to the commit itself, which detaches HEAD.
 * A remote branch gets a local one that follows it. Asks when there are several choices.
 */
export async function checkout(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const refs = await readBranches(git);
  const local = new Set(refs.filter(isLocal).map(({ label }) => label.name));
  const remotes = repository.state.remotes.map(({ name }) => `${name}/`);
  const branches: Target[] = [];
  for (const { label, commit: last } of refs) {
    const { kind, name } = label;
    if (last !== commit) continue;
    if (kind === 'branch') {
      branches.push({
        label: name,
        description: t('checkout.branch'),
        go: () => repository.checkout(name),
      });
    }
    const remote = remotes.find((start) => name.startsWith(start));
    const short = name.slice(remote?.length);
    // A local branch of this name is somewhere else: the user can go to it from its own commit.
    if (kind !== 'remoteBranch' || remote === undefined || local.has(short)) continue;
    branches.push({
      label: short,
      description: t('checkout.tracking', { upstream: name }),
      async go() {
        await repository.createBranch(short, true, commit);
        await repository.setBranchUpstream(short, name);
      },
    });
  }

  const { HEAD } = repository.state;
  const isThere = HEAD?.commit === commit;
  const detached: Target = {
    label: t('checkout.commit', { commit: shorten(commit) }),
    description: t('checkout.detached'),
    go: () => repository.checkout(commit),
  };
  const [only] = branches;
  if (only && branches.length === 1) {
    await only.go();
  } else if (only) {
    const targets = isThere ? branches : [...branches, detached];
    const chosen = await vscode.window.showQuickPick(targets, {
      placeHolder: t('checkout.question'),
    });
    await chosen?.go();
  } else if (!isThere) {
    const question = t('checkout.detachedQuestion', { commit: shorten(commit) });
    const answer = await ask(question, t('checkout.detachedDetail'), t('checkout.confirm'));
    if (answer !== undefined) await detached.go();
  } else {
    // The branches that are there are the current one, or follow a local one that is elsewhere.
    void vscode.window.showInformationMessage(t('checkout.current'));
  }
}

/** Creates a branch on a commit, with the name that the user gives, and moves HEAD to it. */
export async function createBranch(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const taken = new Set((await readBranches(git)).filter(isLocal).map(({ label }) => label.name));
  // Like VS Code: Git refuses the spaces.
  const clean = (typed: string) => typed.trim().replace(/\s+/g, '-');
  const typed = await vscode.window.showInputBox({
    prompt: t('branch.prompt', { commit: shorten(commit) }),
    placeHolder: t('branch.placeholder'),
    validateInput(value) {
      const name = clean(value);
      if (taken.has(name)) return t('branch.taken', { name });
      if (name === value) return undefined;
      const severity = vscode.InputBoxValidationSeverity.Info;
      return { message: t('branch.cleaned', { name }), severity };
    },
  });
  const name = clean(typed ?? '');
  if (name !== '') await repository.createBranch(name, true, commit);
}

const shorten = (hash: string) => hash.slice(0, 7);

const isLocal = ({ label: { kind } }: Ref) => kind === 'branch' || kind === 'currentBranch';

async function readBranches(git: Git): Promise<Ref[]> {
  const folders = ['refs/heads', 'refs/remotes'];
  return parseRefs(String(await git(['for-each-ref', `--format=${REF_FORMAT}`, ...folders])));
}

const pathsOf = (changes: Changes) => changes.map(({ uri }) => uri.fsPath);
const nameOf = (file: vscode.Uri) => basename(file.fsPath);

/** The same for every spelling of a path, on the systems that ignore its case. */
const keyOf = (file: vscode.Uri) =>
  process.platform === 'linux' ? file.toString() : file.toString().toLowerCase();

function settingsOf(repository: GitRepository): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('git', repository.rootUri);
}

/** Asks a question that stops the user, and returns their answer. */
export function ask(
  question: string,
  detail: string,
  ...answers: string[]
): Thenable<string | undefined> {
  return vscode.window.showWarningMessage(question, { modal: true, detail }, ...answers);
}

/**
 * Asks what to do with the files that one side deleted and that the other changed. Returns those to
 * delete, or `undefined` when the user gives up.
 */
async function chooseDeletions(changes: Changes, t: Translate): Promise<vscode.Uri[] | undefined> {
  const unwanted: vscode.Uri[] = [];
  for (const { status, uri } of changes) {
    const byUs = status === GitStatus.DELETED_BY_US;
    if (!byUs && status !== GitStatus.DELETED_BY_THEM) continue;
    if (!(await exists(uri))) continue; // The user already chose to delete it.

    const [keep, remove] = [t('deletion.keep'), t('deletion.delete')];
    const question = t(byUs ? 'deletion.byUs' : 'deletion.byThem', { name: nameOf(uri) });
    const answer = await ask(question, '', keep, remove);
    if (answer === undefined) return undefined;
    if (answer === remove) unwanted.push(uri);
  }
  return unwanted;
}

function exists(file: vscode.Uri): Thenable<boolean> {
  return vscode.workspace.fs.stat(file).then(
    () => true,
    () => false,
  );
}

/** Asks for confirmation when files still have conflict markers. */
async function acceptMarkers(changes: Changes, t: Translate): Promise<boolean> {
  const inConflict = changes.filter(
    ({ status }) => status === GitStatus.BOTH_MODIFIED || status === GitStatus.BOTH_ADDED,
  );
  const hasMarkers = await Promise.all(
    inConflict.map(async ({ uri }) => {
      // A file that the user deleted has no marker left.
      const content = await vscode.workspace.fs.readFile(uri).then(undefined, () => undefined);
      return /^(<{7}|>{7})\s/m.test(new TextDecoder().decode(content));
    }),
  );
  const unresolved = inConflict.filter((_, index) => hasMarkers[index]);
  const [first] = unresolved;
  if (!first) return true;

  const question =
    unresolved.length === 1
      ? t('markers.file', { name: nameOf(first.uri) })
      : t('markers.files', { count: unresolved.length });
  return (await ask(question, '', t('markers.confirm'))) !== undefined;
}

async function confirmLoss(changes: Changes, t: Translate): Promise<boolean> {
  const [first] = changes;
  if (!first) return false;
  const count = changes.length;
  const name = nameOf(first.uri);

  if (first.status !== GitStatus.UNTRACKED) {
    const question = count === 1 ? t('discard.file', { name }) : t('discard.files', { count });
    return (await ask(question, t('discard.detail'), t('discard.confirm'))) !== undefined;
  }
  const question = count === 1 ? t('delete.file', { name }) : t('delete.files', { count });
  const detail = t(goesToTrash() ? 'delete.trash' : 'delete.forever');
  return (await ask(question, detail, t('delete.confirm'))) !== undefined;
}

/** Whether VS Code moves the untracked files to the trash: it does the same check. */
function goesToTrash(): boolean {
  const isSnap = process.platform === 'linux' && process.env['SNAP'] !== undefined;
  return (
    vscode.workspace.getConfiguration('git').get<boolean>('discardUntrackedChangesToTrash', true) &&
    vscode.env.remoteName === undefined &&
    !isSnap
  );
}

/** Asks for confirmation when the settings protect the branch. */
async function acceptBranch(repository: GitRepository, t: Translate): Promise<boolean> {
  const branch = repository.state.HEAD?.name;
  const isFree = settingsOf(repository).get('branchProtectionPrompt') === 'alwaysCommit';
  if (branch === undefined || isFree || !repository.isBranchProtected?.()) return true;
  return (await ask(t('protected.question', { branch }), '', t('protected.confirm'))) !== undefined;
}

/** Offers to save the files whose changes would miss the commit. */
async function saveFiles(repository: GitRepository, all: boolean, t: Translate): Promise<boolean> {
  const setting = settingsOf(repository).get<string>('promptToSaveFilesBeforeCommit', 'always');
  const root = `${keyOf(repository.rootUri)}/`;
  const staged = new Set(repository.state.indexChanges.map(({ uri }) => keyOf(uri)));
  const isStaged = ({ uri }: vscode.TextDocument) => staged.has(keyOf(uri));

  const unsaved = vscode.workspace.textDocuments
    .filter(({ isDirty, uri }) => isDirty && keyOf(uri).startsWith(root))
    .filter((document) => (all && setting === 'always') || isStaged(document));
  const [first] = unsaved;
  if (!first || setting === 'never') return true;

  const question =
    unsaved.length === 1
      ? t('unsaved.file', { name: nameOf(first.uri) })
      : t('unsaved.files', { count: unsaved.length });
  const save = t('unsaved.save');
  const answer = await ask(question, t('unsaved.detail'), save, t('unsaved.ignore'));
  if (answer !== save) return answer !== undefined;

  const saved = await Promise.all(unsaved.map((document) => document.save()));
  const toStage = unsaved.filter(isStaged);
  if (toStage.length > 0) await repository.add(toStage.map(({ uri }) => uri.fsPath));
  return saved.every(Boolean);
}

/** Asks how to bring the two branches together, and remembers it for this repository. */
async function chooseReconciliation(repository: GitRepository, t: Translate): Promise<boolean> {
  const [merge, rebase] = [t('diverged.merge'), t('diverged.rebase')];
  const answer = await ask(t('diverged.question'), t('diverged.detail'), merge, rebase);
  if (answer === undefined) return false;
  await repository.setConfig('pull.rebase', String(answer === rebase));
  return true;
}
