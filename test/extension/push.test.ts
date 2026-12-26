import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { answerWith, eventually, letUserAnswer, openProject, Page, type Project } from './tools.ts';

suite('A branch rewritten since its last push', () => {
  let page: Page;
  let project: Project;
  let repository: string;
  const branch = 'feature/shop';

  /** Opens the tab on a branch, whose last commit the user has just amended. */
  async function open(name: string): Promise<void> {
    project = await openProject('series');
    repository = project.id;
    await project.run('switch', '--quiet', name);
    await project.run('branch', '--quiet', `--set-upstream-to=origin/${name}`);
    await project.run('commit', '--quiet', '--amend', '--message=Mine');
    await project.refresh();
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await isAt(1, 1);
  }

  teardown(async () => {
    letUserAnswer();
    page.close();
    await project.close();
  });

  const push = () => page.ask({ type: 'push', repository });
  const isAt = (ahead: number, behind: number) =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.shown?.upstream?.ahead, ahead);
      assert.equal(page.shown.upstream.behind, behind);
    });
  const fails = (reason: string) =>
    eventually(() => {
      assert.equal(page.problem?.action, 'push');
      assert.equal(page.problem.reason, reason);
    });
  /** The last commit of a branch of the remote. */
  const onRemote = (name: string) =>
    project.run('--git-dir', project.remote, 'log', '-1', '--format=%s', name);

  test('is pushed by force once the user agrees', async () => {
    await open(branch);
    const questions = answerWith(undefined, 'Force the push');
    push();
    await eventually(() =>
      assert.deepEqual(questions, ['Force the push of “feature/shop” to “origin/feature/shop”?']),
    );
    await isAt(1, 1);
    assert.equal(page.problem, undefined);
    assert.equal(await onRemote(branch), 'Add the currency');

    push();
    await isAt(0, 0);
    assert.equal(page.problem, undefined);
    assert.equal(await onRemote(branch), 'Mine');
  });

  test('never replaces what someone else has pushed', async () => {
    await open(branch);
    let count = 0;
    Object.assign(vscode.window, {
      async showWarningMessage() {
        count++;
        await project.receive('late.js', '// Late\n', branch);
        return 'Force the push';
      },
    });
    push();
    await fails('overtaken');
    assert.equal(count, 1);
    assert.equal(await onRemote(branch), 'Change late.js');

    // Git does not know this commit yet, then the user has it to pull: there is nothing to force.
    push();
    await fails('behind');
    page.ask({ type: 'fetch', repository });
    await isAt(1, 2);
    push();
    await fails('behind');
    assert.equal(count, 1);
    assert.equal(await onRemote(branch), 'Change late.js');
  });

  test('is never pushed by force when the others are merged into it', async () => {
    await open('main');
    const questions = answerWith('Force the push');
    push();
    await fails('baseRewritten');
    assert.match(page.problem?.details ?? '', /\[rejected\]/);
    assert.deepEqual(questions, []);
    assert.equal(await onRemote('main'), 'Raise the price');
  });
});
