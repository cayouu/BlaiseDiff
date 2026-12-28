import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import {
  answerWith,
  eventually,
  letUserAnswer,
  openProject,
  Page,
  readNotices,
  type Project,
} from './tools.ts';

suite('A file brought back', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  setup(async () => {
    project = await openProject('merge');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.ok(page.state.history));
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await project.close();
  });

  const cart = 'export const cart = [];\n';
  const [old, last] = ['0', 'cart.length'].map(
    (total) => `${cart}export const total = () => ${total};\n`,
  ) as [string, string];
  const mine = '// Mine\n';

  const hashOf = (revision: string) => project.run('rev-parse', revision);
  const read = async (path = 'cart.js') =>
    (await readFile(join(project.directory, path), 'utf8')).replaceAll('\r\n', '\n');

  /**
   * Asks for a file as one of the last two commits has it, compared with the other one. Returns
   * what the user calls this commit.
   */
  async function restore(revision: 'main' | 'main~1', path = 'cart.js'): Promise<string> {
    const before = await hashOf(revision === 'main' ? 'main~1' : 'main');
    const after = await hashOf(revision);
    const name = after.slice(0, 7);
    page.ask({ type: 'restoreFile', repository, before, after, path, name });
    return name;
  }

  const isIdle = () =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
    });
  const shows = (files: Page['files']) => eventually(() => assert.deepEqual(page.files, files));

  test('is among the changes, without a question when nothing is lost', async () => {
    const questions = answerWith();
    await restore('main~1');
    await shows({ unstaged: 'cart.js' });
    assert.equal(await read(), old);
    assert.deepEqual(questions, []);
  });

  test('only replaces what is not committed once the user agrees', async () => {
    await project.write('cart.js', mine);
    await project.refresh();
    await shows({ unstaged: 'cart.js' });
    const questions = answerWith(undefined, 'Replace');
    const commit = await restore('main');
    const question = `Replace “cart.js” with the one of ${commit}?`;
    await eventually(() => assert.deepEqual(questions, [question]));
    await isIdle();
    assert.equal(await read(), mine);

    await restore('main');
    await shows({});
    assert.deepEqual(questions, [question, question]);
    assert.equal(await read(), last);

    const notices = readNotices();
    await restore('main');
    await eventually(() =>
      assert.deepEqual(notices, [`“cart.js” is already as it is in ${commit}.`]),
    );
  });

  test('replaces what the user has not saved, if they agree', async () => {
    const uri = vscode.Uri.file(join(project.directory, 'cart.js'));
    const editor = await vscode.window.showTextDocument(uri);
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), mine));
    const questions = answerWith(undefined, 'Replace');
    await restore('main~1');
    await eventually(() => assert.equal(questions.length, 1));
    await isIdle();
    assert.ok(editor.document.isDirty);

    await restore('main~1');
    await eventually(() => {
      assert.equal(editor.document.isDirty, false);
      assert.equal(editor.document.getText().replaceAll('\r\n', '\n'), old);
    });
    assert.equal(await read(), old);
  });

  test('is the one of the parent when the commit deleted it', async () => {
    await project.run('rm', '--quiet', 'cart.js');
    await project.run('commit', '--quiet', '--message=Delete the cart');
    await project.refresh();
    const questions = answerWith();
    await restore('main');
    await shows({ untracked: 'cart.js' });
    assert.equal(await read(), last);
    assert.deepEqual(questions, []);
  });

  test('never takes the place of a folder', async () => {
    await rm(join(project.directory, 'cart.js'));
    await mkdir(join(project.directory, 'cart.js'));
    await project.write('cart.js/kept.txt', 'Kept\n');
    await restore('main');
    await eventually(() => {
      assert.equal(page.problem?.action, 'restoreFile');
      assert.match(page.problem.details, /There is a folder named cart\.js/);
    });
    assert.equal(await read('cart.js/kept.txt'), 'Kept\n');
  });

  test('is never the commit of a submodule', async () => {
    const library = await hashOf('main');
    await project.run('update-index', '--add', '--cacheinfo', `160000,${library},lib`);
    await project.run('commit', '--quiet', '--message=Add the library');
    const notices = readNotices();
    await restore('main', 'lib');
    await eventually(() =>
      assert.deepEqual(notices, [
        '“lib” is another repository: BlaiseDiff only brings back files.',
      ]),
    );
  });
});
