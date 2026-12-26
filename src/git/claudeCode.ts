/**
 * Hands conflicts over to Claude Code, the extension of Anthropic that the user installed and
 * signed in to. BlaiseDiff only opens it, with a message that the user reads and sends by
 * themselves: it talks to no one, and never knows who the user is for Claude.
 */
import * as vscode from 'vscode';
import { describeConflicts } from '../core/conflicts.ts';
import { parseRefs, REF_FORMAT } from '../core/history.ts';
import type { Translate } from '../core/i18n.ts';
import { shorten } from './actions.ts';
import { describeHead } from './changes.ts';
import type { GitRepository } from './gitExtension.ts';
import { findOperation, readProgress, readSides } from './operation.ts';
import type { Git } from './run.ts';

const EXTENSION = 'anthropic.claude-code';
/** Opens Claude Code in the side bar, with a message to send since `FIRST_VERSION`. */
const COMMAND = 'claude-vscode.sidebar.open';
const FIRST_VERSION = '2.1.330';

/** Whether Claude Code is there, and can receive a message. */
export function findClaudeCode(): 'ready' | 'outdated' | 'missing' {
  const extension = vscode.extensions.getExtension<unknown>(EXTENSION);
  if (!extension) return 'missing';
  const { version = '' } = extension.packageJSON as { version?: string };
  const isRecent = version.localeCompare(FIRST_VERSION, 'en', { numeric: true }) >= 0;
  return isRecent ? 'ready' : 'outdated';
}

/** Opens Claude Code with what it needs to resolve the conflicts of a repository. */
export async function resolveWithClaude(
  repository: GitRepository,
  git: Git,
  t: Translate,
): Promise<void> {
  const state = findClaudeCode();
  if (state !== 'ready') {
    const answer = await vscode.window.showInformationMessage(
      t(`claude.${state}`),
      t('claude.show'),
    );
    if (answer !== undefined) await vscode.commands.executeCommand('extension.open', EXTENSION);
    return;
  }

  const root = repository.rootUri.fsPath;
  const [operation, unmerged] = await Promise.all([
    findOperation(root),
    git(['diff', '--name-only', '--no-relative', '--diff-filter=U', '-z']),
  ]);
  const paths = String(unmerged).split('\0').filter(Boolean);
  // The user may have resolved them since the page showed them.
  if (paths.length === 0) return;

  const { branch, other } = await readSides(root, operation);
  const hasCommit = operation !== undefined && operation !== 'merge';
  const [start] = vscode.workspace.workspaceFolders ?? [];
  const prompt = describeConflicts(
    {
      operation,
      branch: branch ?? describeHead(repository).branch,
      other: other === undefined ? undefined : await nameOf(git, other),
      commit: hasCommit ? (await readProgress(root, operation)).commit : undefined,
      folder: start?.uri.toString() === repository.rootUri.toString() ? undefined : root,
      paths,
    },
    t,
  );
  await vscode.commands.executeCommand(COMMAND, { prompt });
}

/** The name of a branch that is on this commit, or else its hash. */
async function nameOf(git: Git, commit: string): Promise<string> {
  const format = `--format=${REF_FORMAT}`;
  const folders = ['refs/heads', 'refs/remotes'];
  const output = await git(['for-each-ref', `--points-at=${commit}`, format, ...folders]);
  return parseRefs(String(output))[0]?.label.name ?? shorten(commit);
}
