import * as vscode from 'vscode';
import {
  annotate,
  findLine,
  originOf,
  type BlamedCommit,
  type BlamedLines,
} from '../core/blame.ts';
import { createElapsed } from '../core/elapsed.ts';
import type { Locale, Translate } from '../core/i18n.ts';
import { readBlame, readChanges } from '../git/blame.ts';
import { idOf, pathIn } from '../git/changes.ts';
import type { GitRepository } from '../git/gitExtension.ts';
import type { GitRepositories } from '../git/repositories.ts';

/** How long the cursor stays on a line before the editor shows its commit, in milliseconds. */
const PAUSE = 150;

/** How many files keep what Git said of their lines in a commit. */
const KEPT = 8;

/** The commands that the links of the hover run: VS Code refuses the others. */
export const SHOW_COMMIT = 'blaisediff.showCommit';
export const SHOW_LINE_HISTORY = 'blaisediff.showLineHistory';

interface Dependencies {
  locale: Locale;
  log: vscode.LogOutputChannel;
  repositories: GitRepositories;
  t: Translate;
}

/** What Git reads, until it answers. Nothing when it fails. */
interface Reading {
  reading: AbortController;
  lines: Promise<BlamedLines[] | undefined>;
}

/** What an editor shows at the end of a line. */
interface Annotation {
  editor: vscode.TextEditor;
  /** From 0, as in the editor. */
  line: number;
  /** The version of the document that has the commit on this line. */
  version: number;
  repository: GitRepository;
  /** Missing when the line is not committed yet. */
  commit: BlamedCommit | undefined;
  text: string;
}

/**
 * Shows, at the end of the line where the cursor is, the commit that last changed it. Only when
 * the user turns the `blaisediff.inlineBlame` setting on.
 */
export class InlineBlame implements vscode.Disposable, vscode.HoverProvider {
  readonly #dependencies: Dependencies;
  readonly #elapsed: (date: number, now: number) => string;
  readonly #dates: Intl.DateTimeFormat;
  readonly #decoration = vscode.window.createTextEditorDecorationType({
    after: {
      color: new vscode.ThemeColor('git.blame.editorDecorationForeground'),
      margin: '0 0 0 3em',
    },
    // What the user types at the end of the line comes before the commit.
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
  readonly #subscriptions: vscode.Disposable;
  #pause: ReturnType<typeof setTimeout> | undefined;
  /** The last file that Git compared with the current commit, in the state that it was in. */
  #changes: (Reading & { key: string }) | undefined;
  /**
   * The files that Git blamed as a commit has them, the last one read at the end. What it says of
   * them never changes, and is slow to get for a long file: the user types without waiting for it.
   */
  readonly #blames = new Map<string, Reading>();
  /** The repository of the file: its commits change what the lines say. */
  #followed: { repository: GitRepository; subscription: vscode.Disposable } | undefined;
  #shown: Annotation | undefined;

  constructor(dependencies: Dependencies) {
    this.#dependencies = dependencies;
    this.#elapsed = createElapsed(dependencies.locale);
    this.#dates = new Intl.DateTimeFormat(dependencies.locale, {
      dateStyle: 'long',
      timeStyle: 'short',
    });
    const refresh = () => this.#schedule();
    this.#subscriptions = vscode.Disposable.from(
      vscode.window.onDidChangeActiveTextEditor(refresh),
      vscode.window.onDidChangeTextEditorSelection(refresh),
      vscode.workspace.onDidChangeTextDocument(refresh),
      vscode.workspace.onDidSaveTextDocument(refresh),
      vscode.workspace.onDidChangeConfiguration((change) => {
        if (change.affectsConfiguration('blaisediff.inlineBlame')) refresh();
      }),
      dependencies.repositories.onDidChange(refresh),
      vscode.languages.registerHoverProvider({ scheme: 'file' }, this),
    );
    refresh();
  }

  /** What the editor shows, where and in which file. The line is from 0, as in the editor. */
  get annotation(): { file: string; line: number; text: string } | undefined {
    const { editor, line, text } = this.#shown ?? {};
    return editor && line !== undefined && text !== undefined
      ? { file: editor.document.uri.toString(), line, text }
      : undefined;
  }

  /** Called by VS Code when the mouse is over a line: the commit is at its end. */
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const shown = this.#shown;
    if (!shown?.commit || shown.editor.document !== document || position.line !== shown.line) {
      return undefined;
    }
    const { end } = document.lineAt(position.line).range;
    return position.isEqual(end)
      ? new vscode.Hover(this.#describe(shown.repository, shown.commit), new vscode.Range(end, end))
      : undefined;
  }

  dispose(): void {
    clearTimeout(this.#pause);
    this.#changes?.reading.abort();
    for (const { reading } of this.#blames.values()) reading.abort();
    this.#blames.clear();
    this.#followed?.subscription.dispose();
    this.#subscriptions.dispose();
    this.#decoration.dispose();
  }

  #schedule(): void {
    // The line that the cursor left has nothing to say in the meantime.
    if (this.#shown && !this.#isAt(this.#shown)) this.#clear();
    clearTimeout(this.#pause);
    this.#pause = setTimeout(() => void this.#update(), PAUSE);
  }

  /** Whether the cursor is still where the editor was when Git read its file. */
  #isAt({ editor, line, version }: Pick<Annotation, 'editor' | 'line' | 'version'>): boolean {
    return (
      vscode.window.activeTextEditor === editor &&
      editor.selections.length === 1 &&
      editor.selection.active.line === line &&
      editor.document.version === version
    );
  }

  async #update(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const repository = editor && this.#findRepository(editor);
    this.#follow(repository);
    const head = repository?.state.HEAD?.commit;
    if (!editor || !repository || head === undefined || editor.selections.length !== 1) {
      this.#clear();
      return;
    }
    const place = { editor, line: editor.selection.active.line, version: editor.document.version };
    const lines = await this.#find(editor.document, repository, head, place.line + 1);
    // The user moved or typed in the meantime: what they did asks again.
    if (!this.#isAt(place)) return;
    if (!lines) {
      this.#clear();
      return;
    }
    const now = Date.now() / 1000;
    const text = annotate(lines.commit, this.#dependencies.t, (date) => this.#elapsed(date, now));
    const { end } = editor.document.lineAt(place.line).range;
    editor.setDecorations(this.#decoration, [
      { range: new vscode.Range(end, end), renderOptions: { after: { contentText: text } } },
    ]);
    this.#shown = { ...place, repository, commit: lines.commit, text };
  }

  /** The repository of the file of an editor, if the user wants to see the commits of its lines. */
  #findRepository({ document }: vscode.TextEditor): GitRepository | undefined {
    const settings = vscode.workspace.getConfiguration('blaisediff', document);
    const isWanted = settings.get('inlineBlame') === true && document.uri.scheme === 'file';
    return isWanted ? this.#dependencies.repositories.findFor(document.uri) : undefined;
  }

  #follow(repository: GitRepository | undefined): void {
    if (this.#followed?.repository === repository) return;
    this.#followed?.subscription.dispose();
    this.#followed = repository && {
      repository,
      subscription: repository.state.onDidChange(() => this.#schedule()),
    };
  }

  /**
   * Finds the commit that last changed a line of a document, from 1. Without a commit, the line is
   * not committed yet. Nothing when the document has no such line, or when Git knows nothing of it.
   */
  async #find(
    document: vscode.TextDocument,
    repository: GitRepository,
    head: string,
    line: number,
  ): Promise<{ commit: BlamedCommit | undefined } | undefined> {
    const path = pathIn(repository, document.uri);
    const changes = await this.#compare(document, repository, head, path);
    const lines = changes && findLine(changes, line);
    // A line that the current commit does not have: a new one, or one of a merge that is not over.
    if (lines?.commit?.hash !== head) return lines;
    // The current commit has it, maybe elsewhere and under another name: an older one changed it.
    const blamed = await this.#blame(repository, head, lines.origin.path ?? path);
    return blamed && findLine(blamed, originOf(lines, line));
  }

  /** Asks Git once for each state of a file which lines the current commit already has. */
  #compare(
    document: vscode.TextDocument,
    repository: GitRepository,
    head: string,
    path: string,
  ): Promise<BlamedLines[] | undefined> {
    const key = [document.uri.toString(), document.version, document.isDirty, head].join('\n');
    if (this.#changes?.key === key) return this.#changes.lines;

    this.#changes?.reading.abort();
    const reading = new AbortController();
    const git = this.#dependencies.repositories.gitIn(repository);
    // Git reads the file on the disk, unless the editor has changes that are not saved.
    const contents = document.isDirty ? document.getText() : undefined;
    const lines = this.#settle(readChanges(git, path, head, contents, reading.signal), reading);
    this.#changes = { key, reading, lines };
    return lines;
  }

  /** Asks Git once for the commits of the lines of a file, as a commit has it. */
  #blame(
    repository: GitRepository,
    head: string,
    path: string,
  ): Promise<BlamedLines[] | undefined> {
    const key = [idOf(repository), head, path].join('\n');
    let blame = this.#blames.get(key);
    this.#blames.delete(key);
    if (!blame) {
      const reading = new AbortController();
      const git = this.#dependencies.repositories.gitIn(repository);
      const lines = this.#settle(readBlame(git, path, head, reading.signal), reading).then(
        (groups) => {
          // Git may answer another time.
          if (!groups && this.#blames.get(key)?.reading === reading) this.#blames.delete(key);
          return groups;
        },
      );
      blame = { reading, lines };
    }
    this.#blames.set(key, blame);
    // The file that the user read longest ago leaves first.
    for (const [oldest, { reading }] of this.#blames) {
      if (this.#blames.size <= KEPT) break;
      reading.abort();
      this.#blames.delete(oldest);
    }
    return blame.lines;
  }

  /** Git has nothing to say of a file that no commit has: this is not a failure to show. */
  #settle(
    lines: Promise<BlamedLines[]>,
    { signal }: AbortController,
  ): Promise<BlamedLines[] | undefined> {
    return lines.catch((error: unknown) => {
      if (!signal.aborted) this.#dependencies.log.debug('blame:', error);
      return undefined;
    });
  }

  #clear(): void {
    const { editor } = this.#shown ?? {};
    this.#shown = undefined;
    // VS Code complains about an editor that is closed.
    if (editor && vscode.window.visibleTextEditors.includes(editor)) {
      editor.setDecorations(this.#decoration, []);
    }
  }

  /** What the hover says of a commit. Its links lead to the tab. */
  #describe(repository: GitRepository, commit: BlamedCommit): vscode.MarkdownString {
    const { t } = this.#dependencies;
    const link = (name: string, command: string, ...args: string[]) =>
      `[${name}](command:${command}?${encodeURIComponent(JSON.stringify(args))})`;
    const text = new vscode.MarkdownString('', true);
    text.isTrusted = { enabledCommands: [SHOW_COMMIT, SHOW_LINE_HISTORY] };
    /**
     * What comes from the repository is text: `appendText` takes its meaning away. Word by word,
     * since it also keeps the line from breaking at the spaces.
     */
    const write = (words: string) => {
      words.split(/\s+/).forEach((word, index) => {
        if (index > 0) text.appendMarkdown(' ');
        text.appendText(word);
      });
    };
    text.appendMarkdown('**');
    write(commit.subject.trim());
    text.appendMarkdown('**\n\n$(account) ');
    write(commit.author.trim());
    text.appendMarkdown(' &nbsp; $(calendar) ');
    write(this.#dates.format(commit.date * 1000));
    text.appendMarkdown(` &nbsp; $(git-commit) \`${commit.hash.slice(0, 7)}\`\n\n`);
    text.appendMarkdown(link(t('blame.show'), SHOW_COMMIT, idOf(repository), commit.hash));
    text.appendMarkdown(' &nbsp;|&nbsp; ');
    text.appendMarkdown(link(t('blame.lineHistory'), SHOW_LINE_HISTORY));
    return text;
  }
}
