import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import manifest from '../../package.json' with { type: 'json' };
import type { TestApi } from '../../src/extension.ts';
import type { GitApi, GitExtension, GitRepository } from '../../src/git/gitExtension.ts';
import {
  groupNames,
  parseHostMessage,
  type GroupName,
  type HostMessage,
  type WebviewMessage,
} from '../../src/protocol.ts';
import { initialState, receive } from '../../webview/state.ts';
import type { FixtureName } from '../fixtures/repositories.ts';
import { createTeam, type Team } from '../fixtures/team.ts';

export function findExtension(): vscode.Extension<TestApi> {
  const found = vscode.extensions.getExtension<TestApi>(`${manifest.publisher}.${manifest.name}`);
  if (!found) throw new Error('The extension is not installed.');
  return found;
}

/** Waits until the check passes. After ten seconds, fails for the reason that it gives. */
export async function eventually(check: () => void | Promise<void>): Promise<void> {
  const end = Date.now() + 10_000;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > end) throw error;
    }
    await delay(50);
  }
}

const { showWarningMessage, showInformationMessage, showQuickPick, showInputBox } = vscode.window;
const { getExtension } = vscode.extensions;

/** Answers the questions of the extension in place of the user. Returns those that it asks. */
export function answerWith(...answers: (string | undefined)[]): string[] {
  const questions: string[] = [];
  Object.assign(vscode.window, {
    showWarningMessage(question: string) {
      questions.push(question);
      return Promise.resolve(answers.shift());
    },
  });
  return questions;
}

/**
 * Chooses in the lists of the extension in place of the user, by the name of a choice. Returns
 * what each list offers, as `name: description`.
 */
export function chooseWith(...names: (string | undefined)[]): string[][] {
  const lists: string[][] = [];
  Object.assign(vscode.window, {
    showQuickPick(choices: readonly vscode.QuickPickItem[]) {
      lists.push(choices.map(({ label, description = '' }) => `${label}: ${description}`));
      const name = names.shift();
      return Promise.resolve(choices.find(({ label }) => label === name));
    },
  });
  return lists;
}

/**
 * Ticks choices by their names in the lists of the extension, in place of the user. Returns what
 * each list offers, as `name: description`. A list without anything closes by itself.
 */
export function tickWith(...names: (string[] | undefined)[]): string[][] {
  const lists: string[][] = [];
  Object.assign(vscode.window, {
    async showQuickPick(offered: Promise<readonly vscode.QuickPickItem[]>) {
      const choices = await offered;
      lists.push(choices.map(({ label, description = '' }) => `${label}: ${description}`));
      const ticked = choices.length === 0 ? undefined : names.shift();
      return ticked && choices.filter(({ label }) => ticked.includes(label));
    },
  });
  return lists;
}

/**
 * Types in the input boxes of the extension in place of the user. Returns what each box says of
 * the text that it receives: nothing when it accepts it as it is.
 */
export function typeWith(...texts: (string | undefined)[]): string[] {
  const remarks: string[] = [];
  fillBoxes(texts, ({ remark }) => remarks.push(remark));
  return remarks;
}

/** An input box of the extension: what it asks, the text that it starts with, and what it says. */
interface Box {
  prompt: string;
  value: string;
  remark: string;
}

/** The same, for each box to say more of itself. */
export function fillBoxes(texts: (string | undefined)[], onBox: (box: Box) => void): void {
  Object.assign(vscode.window, {
    async showInputBox({ prompt = '', value = '', ...options }: vscode.InputBoxOptions = {}) {
      const text = texts.shift();
      const found = text === undefined ? undefined : await options.validateInput?.(text);
      const remark = typeof found === 'object' && found ? found.message : (found ?? '');
      onBox({ prompt, value, remark });
      return text;
    },
  });
}

/** Keeps what the extension tells the user, instead of showing it. */
export function readNotices(): string[] {
  const notices: string[] = [];
  Object.assign(vscode.window, {
    showInformationMessage(notice: string) {
      notices.push(notice);
      return Promise.resolve(undefined);
    },
  });
  return notices;
}

/**
 * Stands in for Claude Code, whose real version the tests never open. Returns the messages that it
 * receives, which its user would then read and send.
 */
export function pretendClaudeCode(version: string): { prompts: string[]; dispose: () => void } {
  const prompts: string[] = [];
  const command = vscode.commands.registerCommand(
    'claude-vscode.sidebar.open',
    ({ prompt }: { prompt: string }) => void prompts.push(prompt),
  );
  Object.assign(vscode.extensions, {
    getExtension: (id: string) =>
      id === 'anthropic.claude-code' ? { packageJSON: { version } } : getExtension(id),
  });
  return {
    prompts,
    dispose() {
      command.dispose();
      Object.assign(vscode.extensions, { getExtension });
    },
  };
}

export function letUserAnswer(): void {
  Object.assign(vscode.window, {
    showWarningMessage,
    showInformationMessage,
    showQuickPick,
    showInputBox,
  });
}

/** Stands in for the page of the tab: asks what a user would ask, and keeps what it receives. */
export class Page {
  /** What the page would show. */
  state = initialState;
  readonly #asked = new vscode.EventEmitter<WebviewMessage>();
  readonly #closed = new vscode.EventEmitter<void>();
  readonly #viewed = new vscode.EventEmitter<void>();
  #isClosed = false;
  #isHidden = false;
  /** Everything that the extension said. */
  readonly received: HostMessage[] = [];
  /** What the extension said after the tab closed: VS Code refuses it. */
  readonly late: unknown[] = [];

  static async open(): Promise<Page> {
    const page = new Page();
    const panel = {
      viewColumn: vscode.ViewColumn.One,
      get visible() {
        return !page.#isHidden;
      },
      // VS Code loads the page later.
      reveal: () => void setImmediate(() => page.show()),
      onDidChangeViewState: page.#viewed.event,
      onDidDispose: page.#closed.event,
      dispose: () => page.close(),
      webview: {
        cspSource: '',
        asWebviewUri: (uri: vscode.Uri) => uri,
        onDidReceiveMessage: page.#asked.event,
        postMessage(data: unknown) {
          if (page.#isClosed) page.late.push(data);
          // VS Code drops what the extension says to a page that it discarded.
          if (page.#isHidden) return Promise.resolve(false);
          const message = parseHostMessage(JSON.parse(JSON.stringify(data)));
          if (!message) throw new Error(`Invalid message: ${JSON.stringify(data)}`);
          page.received.push(message);
          page.state = receive(page.state, message);
          return Promise.resolve(true);
        },
      },
    };
    const { mainPanel } = await findExtension().activate();
    await mainPanel.deserializeWebviewPanel(panel as unknown as vscode.WebviewPanel);
    page.ask({ type: 'ready' });
    return page;
  }

  ask(message: WebviewMessage): void {
    // The page keeps what the user writes in it: the extension does not send it back.
    if (message.type === 'draft') this.state = receive(this.state, message);
    this.#asked.fire(message);
  }

  /** The user goes to another tab: VS Code discards the page, which no longer listens. */
  hide(): void {
    this.#isHidden = true;
    this.#viewed.fire();
  }

  /** The tab comes back to the front, with a new page if VS Code discarded the previous one. */
  show(): void {
    if (!this.#isHidden) return;
    this.#isHidden = false;
    this.#viewed.fire();
    this.state = initialState;
    this.ask({ type: 'ready' });
  }

  close(): void {
    this.#isClosed = true;
    this.#closed.fire();
  }

  /** The repository that the page shows. */
  get shown() {
    const { repositories } = this.state;
    return repositories.status === 'ready' ? repositories.shown : undefined;
  }

  get draft() {
    return this.state.draft.draft;
  }

  get problem() {
    return this.state.problem;
  }

  /** The files of each list that is not empty, for instance `{ staged: 'a.txt b.txt' }`. */
  get files(): Partial<Record<GroupName, string>> {
    const lists = groupNames.map((group) => {
      const paths = this.shown?.groups[group].map(({ path }) => path) ?? [];
      return [group, paths.sort().join(' ')] as const;
    });
    return Object.fromEntries(lists.filter(([, paths]) => paths !== ''));
  }
}

/** The Git extension, with what only the tests use. */
interface TestGitApi extends GitApi {
  openRepository(root: vscode.Uri): Promise<TestRepository | null>;
}
type TestRepository = GitRepository & { status(): Promise<void> };

export interface Project extends Team {
  /** Identifies the repository in the messages of the page. */
  id: string;
  /** The one that is open now: `refresh` can open the repository again. */
  readonly repository: GitRepository;
  /**
   * Makes VS Code look at the files: by itself, it only does when its window has the focus.
   * VS Code may still be looking when this ends: what the page shows tells when it is done.
   * On Windows, Git can fail to read what the test has just written: VS Code then tries again.
   * If it was asked twice in the meantime, it gives the same failure for ever, without looking:
   * only a repository that is opened again forgets it.
   */
  refresh(): Promise<void>;
  /** Makes VS Code give the same failure each time that it looks at the files, as above. */
  jam(): Promise<void>;
  close(): Promise<void>;
}

/** Makes a repository that has a remote, and opens it in VS Code. */
export async function openProject(name: FixtureName): Promise<Project> {
  const parent = await mkdtemp(join(tmpdir(), 'blaisediff-'));
  const team = await createTeam(name, parent);

  const git = await vscode.extensions.getExtension<GitExtension>('vscode.git')?.activate();
  const api = git?.getAPI(1) as TestGitApi | undefined;
  const open = async () => {
    const opened = await api?.openRepository(vscode.Uri.file(team.directory));
    if (!opened) throw new Error('VS Code did not open the repository.');
    return opened;
  };
  let repository = await open();

  return {
    ...team,
    id: repository.rootUri.toString(),
    get repository() {
      return repository;
    },
    refresh() {
      let failures = 0;
      return eventually(async () => {
        if (failures >= 3) {
          await vscode.commands.executeCommand('git.close', repository);
          await eventually(async () => {
            // In older versions, only this command opens a repository that was closed.
            await vscode.commands.executeCommand('git.openRepository', team.directory);
            repository = await open();
          });
          failures = 0;
        }
        failures++;
        await repository.status();
      });
    },
    async jam() {
      const config = join(team.directory, '.git', 'config');
      const settings = await readFile(config);
      // Not at the first try when VS Code was already looking at the files by itself.
      await eventually(async () => {
        await writeFile(config, '[broken');
        await Promise.allSettled([repository.status(), repository.status()]);
        await writeFile(config, settings);
        await assert.rejects(repository.status());
      });
    },
    async close() {
      // VS Code also opens the submodules.
      const root = repository.rootUri.toString();
      const opened = api?.repositories.filter(({ rootUri }) => rootUri.toString().startsWith(root));
      for (const each of opened ?? []) await vscode.commands.executeCommand('git.close', each);
      await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
