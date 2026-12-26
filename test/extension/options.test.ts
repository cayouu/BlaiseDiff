import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { everything } from '../../src/core/search.ts';
import type { InlineBlame } from '../../src/editor/inlineBlame.ts';
import type { Search } from '../../src/protocol.ts';
import {
  eventually,
  findExtension,
  letUserAnswer,
  openProject,
  Page,
  readNotices,
  type Project,
} from './tools.ts';

const SHOW_COMMIT = 'blaisediff.showCommit';
const SHOW_LINE_HISTORY = 'blaisediff.showLineHistory';

/**
 * The file `cart.js` of the test repository has two lines: the last commit of `main` changed the
 * second one, which an older one had added.
 */
suite('In an editor', () => {
  let page: Page;
  let project: Project;
  let repository: string;
  let inlineBlame: InlineBlame;
  const settings = () => vscode.workspace.getConfiguration('blaisediff');

  setup(async () => {
    project = await openProject('merge');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.equal(page.state.history?.commits.length, 7));
    ({ inlineBlame } = await findExtension().activate());
    await settings().update('inlineBlame', true, vscode.ConfigurationTarget.Global);
  });

  teardown(async () => {
    letUserAnswer();
    await settings().update('inlineBlame', undefined, vscode.ConfigurationTarget.Global);
    // Without what the test typed: VS Code would ask whether to save it.
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    page.close();
    await project.close();
  });

  const hashOf = (revision: string) => project.run('rev-parse', `${revision}^{commit}`);
  const fileOf = (path: string) => vscode.Uri.file(join(project.directory, path));

  /** Opens a file of the repository, with the cursor on a line: the first one is 0. */
  async function open(path: string, line = 0): Promise<vscode.TextEditor> {
    const editor = await vscode.window.showTextDocument(fileOf(path));
    goTo(editor, line);
    return editor;
  }

  function goTo(editor: vscode.TextEditor, line: number): void {
    editor.selection = new vscode.Selection(line, 0, line, 0);
  }

  const typeAbove = (editor: vscode.TextEditor, text: string) =>
    editor.edit((edit) => edit.insert(new vscode.Position(0, 0), text));

  /** Checks what the end of a line says, without the marks that keep its parts in their order. */
  const says = (line: number, text: RegExp) =>
    eventually(() => {
      const shown = inlineBlame.annotation;
      assert.equal(shown?.line, line);
      assert.match(shown.text.replace(/[\u2068\u2069]/g, ''), text);
    });

  /** Checks that no line says anything, even once Git has read the file. */
  async function saysNothing(): Promise<void> {
    await eventually(() => assert.equal(inlineBlame.annotation, undefined));
    await delay(500);
    assert.equal(inlineBlame.annotation, undefined);
  }

  /** What the hover of BlaiseDiff says at a place of the file, if it says anything there. */
  async function hoverAt(
    { document }: vscode.TextEditor,
    position: vscode.Position,
  ): Promise<vscode.MarkdownString | undefined> {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document.uri,
      position,
    );
    return hovers
      .flatMap(({ contents }) => contents)
      .filter((content) => content instanceof vscode.MarkdownString)
      .find(({ value }) => value.includes(SHOW_COMMIT));
  }

  const endOf = ({ document }: vscode.TextEditor, line: number) => document.lineAt(line).range.end;

  /** The file whose line says something. */
  const annotated = () => inlineBlame.annotation?.file;
  /** The only branch whose commits the page has. */
  const branch = () => page.state.branches?.shown;

  /** Checks the commits that the page has, and what it knows that they are. */
  const shows = (search: Partial<Search> | undefined, ...subjects: string[]) =>
    eventually(() => {
      const { history } = page.state;
      assert.equal(history?.repository, repository);
      assert.deepEqual(
        history.commits.map(({ subject }) => subject),
        subjects,
      );
      // A message loses on its way what has no value.
      assert.deepEqual(history.search, search && { text: '', ...search });
      assert.equal(page.state.reading, undefined);
    });

  const all = [
    ...['Fix the total', 'Add the search', "Merge branch 'feature/export'", 'Compute the total'],
    ...['Add the export', 'Add the cart', 'Start the project'],
  ];

  suite('the end of the line', () => {
    test('tells which commit changed it last', async () => {
      const editor = await open('cart.js', 1);
      await says(1, /^Ana, .+ • Fix the total$/);
      assert.equal(annotated(), editor.document.uri.toString());
      goTo(editor, 0);
      await says(0, /^Ana, .+ • Add the cart$/);

      // After the last line, there is nothing to tell.
      goTo(editor, 2);
      await saysNothing();

      await open('export.js');
      await says(0, /^Luc, .+ • Add the export$/);
      assert.equal(annotated(), fileOf('export.js').toString());
    });

    test('tells what is not committed, in the file or only in the editor', async () => {
      const editor = await open('cart.js', 0);
      await says(0, /Add the cart/);
      await typeAbove(editor, '// New\n');
      goTo(editor, 0);
      await says(0, /^Not committed yet$/);
      // The lines that follow are still those of their commits.
      goTo(editor, 2);
      await says(2, /Fix the total/);
      assert.equal(
        await hoverAt(editor, endOf(editor, 2)).then((hover) => hover !== undefined),
        true,
      );
      goTo(editor, 0);
      await says(0, /^Not committed yet$/);
      assert.equal(await hoverAt(editor, endOf(editor, 0)), undefined);

      // Once saved, then committed.
      await editor.document.save();
      await says(0, /^Not committed yet$/);
      await project.run('commit', '--quiet', '--all', '--message=Add a comment');
      await project.refresh();
      await says(0, /^Test, (now|1 minute ago) • Add a comment$/);
    });

    test('tells the commits of a file that the user renamed, and of a merge that is not over', async () => {
      await project.run('mv', 'cart.js', 'basket.js');
      await project.refresh();
      await open('basket.js', 1);
      await says(1, /^Ana, .+ • Fix the total$/);

      const other = await openProject('conflict');
      try {
        await assert.rejects(other.run('merge', 'origin/feature/discount'));
        await other.refresh();
        const price = vscode.Uri.file(join(other.directory, 'price.js'));
        const editor = await vscode.window.showTextDocument(price);
        // The lines of both sides, between the marks of the conflict.
        goTo(editor, 1);
        await says(1, /^Ana, .+ • Raise the price$/);
        goTo(editor, 3);
        await says(3, /^Luc, .+ • Add a discount$/);
        goTo(editor, 2);
        await says(2, /^Not committed yet$/);
      } finally {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await other.close();
      }
    });

    test('says nothing of a file that Git does not know, nor when the user turns it off', async () => {
      await project.write('new.js', '// New\n');
      await open('new.js');
      await saysNothing();

      const editor = await open('cart.js', 1);
      await says(1, /Fix the total/);
      await vscode.commands.executeCommand('blaisediff.toggleInlineBlame');
      await saysNothing();
      assert.equal(settings().get('inlineBlame'), false);
      goTo(editor, 0);
      await saysNothing();
      await vscode.commands.executeCommand('blaisediff.toggleInlineBlame');
      await says(0, /Add the cart/);
    });

    test('shows the commit under the mouse, with links to the tab', async () => {
      const editor = await open('cart.js', 1);
      await says(1, /Fix the total/);
      const commit = await hashOf('main');
      const hover = await hoverAt(editor, endOf(editor, 1));
      assert.ok(hover);
      assert.match(hover.value, /^\*\*Fix the total\*\*\n\n/);
      assert.match(hover.value, /\$\(account\) Ana /);
      assert.match(hover.value, /2026/);
      assert.ok(hover.value.includes(`\`${commit.slice(0, 7)}\``));
      const args = encodeURIComponent(JSON.stringify([repository, commit]));
      assert.ok(hover.value.includes(`[Show in BlaiseDiff](command:${SHOW_COMMIT}?${args})`));
      assert.ok(hover.value.includes(`[History of the line](command:${SHOW_LINE_HISTORY}?`));
      // VS Code runs no other command from this hover.
      assert.deepEqual(hover.isTrusted, { enabledCommands: [SHOW_COMMIT, SHOW_LINE_HISTORY] });

      // Only at the end of the line where the cursor is.
      assert.equal(await hoverAt(editor, new vscode.Position(1, 3)), undefined);
      assert.equal(await hoverAt(editor, endOf(editor, 0)), undefined);
    });

    test('shows the message of a commit as text, whatever it says', async () => {
      const subject = '[Quit](command:workbench.action.quit) <b>now</b> $(flame) *please*';
      await project.write('cart.js', 'export const cart = [1];\n');
      await project.run('commit', '--quiet', '--all', `--message=${subject}`);
      await project.refresh();
      const editor = await open('cart.js', 0);
      await says(0, /^Test, .+ • \[Quit\]\(command:workbench\.action\.quit\) <b>now<\/b>/);

      const hover = await hoverAt(editor, endOf(editor, 0));
      assert.ok(hover);
      // Neither a link, nor a tag, nor an icon, nor a style.
      const [title = ''] = hover.value.split('\n');
      assert.ok(title.startsWith('**\\[Quit\\]\\(command:workbench.action.quit\\) '), title);
      assert.ok(title.endsWith(' \\*please\\***'), title);
      for (const active of ['](command:workbench', '<b>', '</b>', ' $(flame)', ' *please*']) {
        assert.ok(!hover.value.includes(active), active);
      }
    });
  });

  test('a commit shows in the tab, among all the others', async () => {
    const commit = await hashOf('main~3');
    const reveals = () => page.received.filter(({ type }) => type === 'reveal');
    page.ask({ type: 'filter', repository, branch: 'refs/heads/feature/export' });
    const words = { ...everything, text: 'CART' };
    page.ask({ type: 'search', repository, ...words });
    await shows({ text: 'CART' }, 'Add the cart');
    assert.equal(branch(), 'refs/heads/feature/export');

    await vscode.commands.executeCommand(SHOW_COMMIT, repository, commit);
    await shows(undefined, ...all);
    assert.deepEqual(page.state.revealed, { type: 'reveal', repository, commit });
    assert.equal(branch(), undefined);

    // Only a commit, and only of a repository that is open.
    await vscode.commands.executeCommand(SHOW_COMMIT, repository, 'main');
    await vscode.commands.executeCommand(SHOW_COMMIT, repository, '--all');
    await vscode.commands.executeCommand(SHOW_COMMIT, 'elsewhere', commit);
    await vscode.commands.executeCommand(SHOW_COMMIT);
    await delay(200);
    assert.equal(reveals().length, 1);

    // From another repository: the page goes to the one of the commit.
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.toString() ?? '';
    page.ask({ type: 'show', repository: workspace });
    await eventually(() => assert.equal(page.state.history?.repository, workspace));
    const other = await hashOf('feature/search');
    await vscode.commands.executeCommand(SHOW_COMMIT, repository, other);
    await shows(undefined, ...all);
    assert.equal(page.shown?.id, repository);
    assert.deepEqual(page.state.revealed, { type: 'reveal', repository, commit: other });
  });

  test('a commit shows once the tab is back, and only once', async () => {
    const commit = await hashOf('main~3');
    page.hide();
    await vscode.commands.executeCommand(SHOW_COMMIT, repository, commit);
    await eventually(() => {
      assert.deepEqual(page.state.revealed, { type: 'reveal', repository, commit });
    });
    await shows(undefined, ...all);

    // The user may be elsewhere in the page when it comes back another time.
    page.hide();
    page.show();
    await shows(undefined, ...all);
    await delay(200);
    assert.equal(page.state.revealed, undefined);
  });

  test('the selected lines have their history in the tab', async () => {
    const commit = await hashOf('main');
    const path = 'cart.js';
    const ask = () => vscode.commands.executeCommand(SHOW_LINE_HISTORY);
    page.ask({ type: 'filter', repository, branch: 'refs/heads/feature/export' });
    await eventually(() => assert.equal(branch(), 'refs/heads/feature/export'));

    const editor = await open(path, 1);
    await ask();
    const second = ['Fix the total', 'Compute the total'];
    await shows({ path, lines: { from: 2, to: 2, commit } }, ...second);
    // Lines are those of a commit, whatever the branch that the user chose.
    assert.equal(branch(), undefined);

    // A selection that ends at the start of a line does not have that line.
    editor.selection = new vscode.Selection(0, 0, 1, 0);
    await ask();
    await shows({ path, lines: { from: 1, to: 1, commit } }, 'Add the cart');
    editor.selection = new vscode.Selection(1, 2, 0, 3);
    await ask();
    await shows({ path, lines: { from: 1, to: 2, commit } }, ...second, 'Add the cart');

    // The editor has two lines that the commit does not have: the others are further down.
    await typeAbove(editor, '// New\n// New\n');
    goTo(editor, 3);
    await ask();
    await shows({ path, lines: { from: 2, to: 2, commit } }, ...second);

    const notices = readNotices();
    editor.selection = new vscode.Selection(0, 0, 1, 5);
    await ask();
    assert.deepEqual(notices, ['These lines are not committed yet.']);
    await shows({ path, lines: { from: 2, to: 2, commit } }, ...second);

    // Another branch may not have these lines: their file remains.
    page.ask({ type: 'filter', repository, branch: 'refs/heads/feature/export' });
    await shows({ path }, 'Add the cart');
  });

  test('lines have no history where Git knows nothing', async () => {
    const notices = readNotices();
    const none = 'This file is not in a Git repository that is open.';
    await vscode.commands.executeCommand(SHOW_LINE_HISTORY);
    assert.deepEqual(notices, [none]);

    await project.write('new.js', '// New\n');
    await open('new.js');
    await vscode.commands.executeCommand(SHOW_LINE_HISTORY);
    // After the last line of a file that is committed.
    await open('cart.js', 2);
    await vscode.commands.executeCommand(SHOW_LINE_HISTORY);
    const uncommitted = 'These lines are not committed yet.';
    assert.deepEqual(notices, [none, uncommitted, uncommitted]);
    await shows(undefined, ...all);
  });
});
