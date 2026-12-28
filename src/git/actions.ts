/** What the user can do to a repository from the tab, with the questions that it raises. */
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { cleanName, isSame } from '../core/branches.ts';
import { parseRefs, REF_FORMAT, type Ref } from '../core/history.ts';
import type { Translate } from '../core/i18n.ts';
import type { Draft, Stash } from '../protocol.ts';
import { pathIn } from './changes.ts';
import { readStashes } from './commits.ts';
import { GitStatus, type GitChange, type GitRepository } from './gitExtension.ts';
import { stashAll, stashPaths } from './stash.ts';
import { areDivergent, explain, hasConflicts } from './problems.ts';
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

/** Returns whether there is a new commit: the user can give up. */
export async function commit(
  repository: GitRepository,
  { text, amend }: Draft,
  all: boolean,
  t: Translate,
): Promise<boolean> {
  if (!(await acceptBranch(repository, t))) return false;
  if (!(await saveFiles(repository, 'commit', all, t))) return false;

  const settings = settingsOf(repository);
  // The tab does not show the untracked files that the user hides.
  const everything = settings.get('untrackedChanges') === 'hidden' ? 'tracked' : true;
  await repository.commit(text, {
    all: all && everything,
    amend,
    signoff: settings.get('alwaysSignOff', false),
    signCommit: settings.get<boolean>('enableCommitSigning') === true || undefined,
  });
  return true;
}

/**
 * Puts the uncommitted changes aside. Without `includeUntracked`, the untracked files stay. The
 * message comes from the one of the commit being written, which then starts over.
 */
export async function stash(
  repository: GitRepository,
  write: Git,
  message: string,
  includeUntracked: boolean,
  t: Translate,
): Promise<void> {
  if (!(await saveFiles(repository, 'stash', true, t))) return;
  if (!(await stashAll(write, includeUntracked, message.trim()))) {
    // Git does not put aside what changed in a submodule, and does not see it as a failure.
    void vscode.window.showInformationMessage(t('stash.nothing'));
    return;
  }
  const { inputBox } = repository;
  if (inputBox.value === message) inputBox.value = '';
}

/** Puts only some files aside, with all their changes, once the user has typed a message or not. */
export async function stashFiles(
  repository: GitRepository,
  write: Git,
  changes: Changes,
  t: Translate,
): Promise<void> {
  if (changes.length === 0) return;
  const message = await vscode.window.showInputBox({
    prompt: t('stashFiles.prompt', { count: changes.length }),
    placeHolder: t('stashFiles.placeholder'),
  });
  if (message === undefined) return;
  const chosen = new Set(changes.map(({ uri }) => pathIn(repository, uri)));
  if (!(await saveFiles(repository, 'stash', true, t, chosen))) return;

  // Without its old path, a renamed file would still be deleted under this name.
  const oldPaths = repository.state.indexChanges
    .filter(({ status, uri }) => {
      return status === GitStatus.INDEX_RENAMED && chosen.has(pathIn(repository, uri));
    })
    .map(({ originalUri }) => pathIn(repository, originalUri));
  const hasUntracked = changes.some(({ status }) => status === GitStatus.UNTRACKED);
  const files = { paths: [...chosen, ...oldPaths], hasUntracked };
  if (!(await stashPaths(write, repository.rootUri.fsPath, files, message.trim()))) {
    void vscode.window.showInformationMessage(t('stash.nothing'));
  }
}

/** Brings back the changes of a stash, and keeps it. */
export async function applyStash(
  repository: GitRepository,
  git: Git,
  hash: string,
  t: Translate,
): Promise<void> {
  const { index } = await findStash(git, hash);
  await bringBack(repository.applyStash(index), t);
}

/** Brings back the changes of a stash and deletes it, unless there are conflicts. */
export async function popStash(
  repository: GitRepository,
  git: Git,
  hash: string,
  t: Translate,
): Promise<void> {
  const { index } = await findStash(git, hash);
  await bringBack(repository.popStash(index), t);
}

export async function dropStash(
  repository: GitRepository,
  git: Git,
  hash: string,
  t: Translate,
): Promise<void> {
  const { message, index } = await findStash(git, hash);
  const question = t('dropStash.question', { name: message || nameStash(index) });
  const answer = await ask(question, t('dropStash.detail'), t('dropStash.confirm'));
  if (answer === undefined) return;
  // Another stash may have come or gone while the user was thinking.
  await repository.dropStash((await findStash(git, hash)).index);
}

/** Git only knows a stash by its number, which changes when others come and go. */
async function findStash(git: Git, hash: string): Promise<Stash> {
  const found = (await readStashes(git)).find((each) => each.hash === hash);
  if (found) return found;
  throw Object.assign(new Error(`No stash is ${hash}.`), { gitErrorCode: 'NoStashFound' });
}

const nameStash = (index: number) => `stash@{${index}}`;

/** Conflicts are not a failure: the changes are back, and the tab shows the files to resolve. */
async function bringBack(restoring: Promise<void>, t: Translate): Promise<void> {
  try {
    await restoring;
  } catch (error) {
    // Git may also leave out untracked files, when others have their names.
    if (!hasConflicts(error) || explain(error).reason === 'localChanges') throw error;
    void vscode.window.showInformationMessage(t('stash.inConflict'));
  }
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

/** The only remote, or the one that the user chooses. Missing when they give up. */
export async function chooseRemote(
  { state: { remotes } }: GitRepository,
  question: string,
): Promise<string | undefined> {
  if (remotes.length === 1) return remotes[0]?.name;
  const choices = remotes.map(({ name, pushUrl = '' }) => ({ label: name, description: pushUrl }));
  return (await vscode.window.showQuickPick(choices, { placeHolder: question }))?.label;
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
    const short = kind === 'remoteBranch' ? splitRemote(repository, name)?.branch : undefined;
    // A local branch of this name is somewhere else: the user can go to it from its own commit.
    if (short === undefined || local.has(short)) continue;
    branches.push({
      label: short,
      description: t('checkout.tracking', { upstream: name }),
      go: () => follow(repository, short, name, commit),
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

/**
 * Moves HEAD to a branch, by its full name. For a remote one, it is the local branch that has its
 * name, or else a new one that follows it.
 */
export async function checkoutBranch(
  repository: GitRepository,
  git: Git,
  ref: string,
  t: Translate,
): Promise<void> {
  const branches = await readBranches(git);
  const { label, commit } = findRef(branches, ref);
  const short =
    label.kind === 'remoteBranch' ? splitRemote(repository, label.name)?.branch : undefined;
  if (short === undefined) {
    await repository.checkout(label.name);
    return;
  }
  const local = branches.find((each) => isLocal(each) && each.label.name === short);
  if (!local) {
    await follow(repository, short, label.name, commit);
    return;
  }
  await repository.checkout(short);
  if (local.commit === commit) return;
  // The user may think that they are where the remote branch is.
  const names = { branch: short, upstream: label.name };
  void vscode.window.showInformationMessage(t('checkout.elsewhere', names));
}

/** Where a remote branch is, and its name there. Missing when its remote is gone. */
export function splitRemote(
  { state }: GitRepository,
  name: string,
): { remote: string; branch: string } | undefined {
  const remote = state.remotes.find((each) => name.startsWith(`${each.name}/`))?.name;
  return remote === undefined ? undefined : { remote, branch: name.slice(remote.length + 1) };
}

/** Creates a branch that follows a remote one, and moves HEAD to it. */
async function follow(
  repository: GitRepository,
  name: string,
  upstream: string,
  commit: string,
): Promise<void> {
  await repository.createBranch(name, true, commit);
  await repository.setBranchUpstream(name, upstream);
}

/** The page may show a branch or a tag that has just been deleted elsewhere. */
export function findRef(refs: readonly Ref[], ref: string): Ref {
  const found = refs.find((each) => each.ref === ref);
  if (found) return found;
  throw Object.assign(new Error(`There is no ${ref}.`), { gitErrorCode: 'NoRefFound' });
}

/** Creates a branch on a commit, with the name that the user gives, and moves HEAD to it. */
export async function createBranch(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const prompt = t('branch.prompt', { commit: shorten(commit) });
  const name = await askName('branch', await readRefs(git, 'refs/heads'), prompt, t);
  if (name !== undefined) await repository.createBranch(name, true, commit);
}

/** Whether Git finds a branch or a tag under a name that only differs by its case. */
export const ignoresCase = process.platform !== 'linux';

/**
 * Asks for a name that none of these branches or tags has. Missing when the user gives up, or keeps
 * the `current` one.
 */
export async function askName(
  kind: 'branch' | 'tag',
  others: readonly Ref[],
  prompt: string,
  t: Translate,
  current?: string,
): Promise<string | undefined> {
  const names = others.map(({ label }) => label.name);
  const clean = (typed: string) => cleanName(typed, names, ignoresCase);
  const typed = await vscode.window.showInputBox({
    prompt,
    placeHolder: t(`${kind}.placeholder`),
    ...(current !== undefined && { value: current }),
    validateInput(value) {
      const name = clean(value);
      const taken = names.find((each) => isSame(each, name, ignoresCase));
      if (taken !== undefined) return t(`${kind}.taken`, { name: taken });
      if (name === value) return undefined;
      const severity = vscode.InputBoxValidationSeverity.Info;
      return { message: t(`${kind}.cleaned`, { name }), severity };
    },
  });
  const name = clean(typed ?? '');
  return name === '' || name === current ? undefined : name;
}

export const shorten = (hash: string) => hash.slice(0, 7);

const isLocal = ({ label: { kind } }: Ref) => kind === 'branch' || kind === 'currentBranch';

const readBranches = (git: Git) => readRefs(git, 'refs/heads', 'refs/remotes');

/** Reads the branches and the tags, or only those of some folders. */
export async function readRefs(git: Git, ...folders: string[]): Promise<Ref[]> {
  return parseRefs(String(await git(['for-each-ref', `--format=${REF_FORMAT}`, ...folders])));
}

const pathsOf = (changes: Changes) => changes.map(({ uri }) => uri.fsPath);
const nameOf = (file: vscode.Uri) => basename(file.fsPath);

/** The same for every spelling of a path, on the systems that ignore its case. */
export const keyOf = (file: vscode.Uri) =>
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

/** Whether a file still has what Git writes around the lines of both sides. */
export async function hasMarkers(file: vscode.Uri): Promise<boolean> {
  // A file that the user deleted has none left.
  const content = await vscode.workspace.fs.readFile(file).then(undefined, () => undefined);
  return /^(<{7}|>{7})\s/m.test(new TextDecoder().decode(content));
}

/** Asks for confirmation when files still have conflict markers. */
async function acceptMarkers(changes: Changes, t: Translate): Promise<boolean> {
  const inConflict = changes.filter(
    ({ status }) => status === GitStatus.BOTH_MODIFIED || status === GitStatus.BOTH_ADDED,
  );
  const areMarked = await Promise.all(inConflict.map(({ uri }) => hasMarkers(uri)));
  const unresolved = inConflict.filter((_, index) => areMarked[index]);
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

/** Offers to save the files whose changes would miss the commit or the stash. */
async function saveFiles(
  repository: GitRepository,
  target: 'commit' | 'stash',
  all: boolean,
  t: Translate,
  chosen?: ReadonlySet<string>,
): Promise<boolean> {
  const [name, texts] =
    target === 'commit'
      ? (['promptToSaveFilesBeforeCommit', 'unsaved'] as const)
      : (['promptToSaveFilesBeforeStash', 'unsavedStash'] as const);
  const setting = settingsOf(repository).get<string>(name, 'always');
  const root = `${keyOf(repository.rootUri)}/`;
  const staged = new Set(repository.state.indexChanges.map(({ uri }) => keyOf(uri)));
  const isStaged = ({ uri }: vscode.TextDocument) => staged.has(keyOf(uri));

  const unsaved = vscode.workspace.textDocuments
    .filter(({ isDirty, uri }) => isDirty && keyOf(uri).startsWith(root))
    .filter((document) => (all && setting === 'always') || isStaged(document))
    .filter(({ uri }) => chosen?.has(pathIn(repository, uri)) ?? true);
  const [first] = unsaved;
  if (!first || setting === 'never') return true;

  const question =
    unsaved.length === 1
      ? t(`${texts}.file`, { name: nameOf(first.uri) })
      : t(`${texts}.files`, { count: unsaved.length });
  const save = t(`${texts}.save`);
  const answer = await ask(question, t(`${texts}.detail`), save, t(`${texts}.ignore`));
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
