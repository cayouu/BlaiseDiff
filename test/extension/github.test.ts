import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { eventually, letUserAnswer, openProject, Page, type Project } from './tools.ts';

const { openExternal } = vscode.env;
const SHOP = 'https://github.com/example/shop';

suite('A repository on GitHub', () => {
  let page: Page;
  let project: Project;
  let repository: string;
  /** The pages that the browser would open. */
  let opened: string[];
  /** What the extension tells the user, with the buttons, and the button that they press. */
  let notices: string[][];
  let answer: string | undefined;

  setup(async () => {
    [opened, notices, answer] = [[], [], undefined];
    Object.assign(vscode.env, {
      openExternal(uri: vscode.Uri) {
        opened.push(uri.toString());
        return Promise.resolve(true);
      },
    });
    Object.assign(vscode.window, {
      showInformationMessage(...notice: string[]) {
        notices.push(notice);
        return Promise.resolve(answer);
      },
    });
    project = await openProject('series');
    // Git goes to the local remote instead: nothing leaves this computer.
    await project.run('config', `url.${project.remote}.insteadOf`, `${SHOP}.git`);
    await project.run('remote', 'set-url', 'origin', `${SHOP}.git`);
    await project.refresh();
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.equal(page.shown?.isOnGitHub, true));
  });

  teardown(async () => {
    letUserAnswer();
    Object.assign(vscode.env, { openExternal });
    page.close();
    await project.close();
  });

  test('shows the commits that its branches have there', async () => {
    const commit = await project.run('rev-parse', 'origin/feature/shop~1');
    page.ask({ type: 'openOnGitHub', repository, commit });
    await eventually(() => assert.deepEqual(opened, [`${SHOP}/commit/${commit}`]));
    assert.deepEqual(notices, []);

    await project.run('commit', '--quiet', '--allow-empty', '--message=Mine');
    const mine = await project.run('rev-parse', 'HEAD');
    page.ask({ type: 'openOnGitHub', repository, commit: mine });
    await eventually(() =>
      assert.match(notices[0]?.[0] ?? '', new RegExp(`has ${mine.slice(0, 7)}, as far as`)),
    );
    assert.equal(opened.length, 1);
  });

  test('offers a pull request for a new branch, except for the main one', async () => {
    await project.run('switch', '--quiet', '--create', 'feature/tax#2');
    await project.refresh();
    await eventually(() => assert.equal(page.shown?.branch, 'feature/tax#2'));
    page.ask({ type: 'publish', repository });
    await eventually(() => {
      assert.equal(page.problem, undefined);
      assert.deepEqual(notices, [['“feature/tax#2” is on GitHub.', 'Create a pull request']]);
    });
    assert.deepEqual(opened, []);

    answer = 'Create a pull request';
    await project.run('switch', '--quiet', '--create', 'feature/next');
    await project.refresh();
    await eventually(() => assert.equal(page.shown?.branch, 'feature/next'));
    page.ask({ type: 'publish', repository });
    await eventually(() => assert.deepEqual(opened, [`${SHOP}/pull/new/feature/next`]));

    await project.run('switch', '--quiet', 'main');
    await project.run('branch', '--unset-upstream');
    await project.refresh();
    await eventually(() => {
      assert.equal(page.shown?.branch, 'main');
      assert.equal(page.shown.upstream, undefined);
    });
    page.ask({ type: 'publish', repository });
    await eventually(() => assert.equal(page.shown?.upstream?.name, 'origin/main'));
    await eventually(() => assert.equal(page.state.action, undefined));
    assert.equal(notices.length, 2);
  });
});
