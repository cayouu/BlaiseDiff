import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { eventually, letUserAnswer, openProject, Page, type Project } from './tools.ts';

const { openExternal } = vscode.env;
const SHOP = 'https://github.com/example/shop';

suite('A repository that has web pages', () => {
  let page: Page;
  let project: Project;
  let repository: string;
  /** What VS Code would give to the browser: a `Uri` would be encoded once more. */
  let opened: unknown[];
  /** What the extension tells the user, with the buttons, and the button that they press. */
  let notices: string[][];
  let answer: string | undefined;

  setup(async () => {
    [opened, notices, answer] = [[], [], undefined];
    Object.assign(vscode.env, {
      openExternal(page: unknown) {
        opened.push(page);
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
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await moveTo(SHOP, 'github');
  });

  async function moveTo(shop: string, host: string) {
    // Git goes to the local remote instead: nothing leaves this computer.
    await project.run('config', `url.${project.remote}.insteadOf`, `${shop}.git`);
    await project.run('remote', 'set-url', 'origin', `${shop}.git`);
    await project.refresh();
    await eventually(() => assert.equal(page.shown?.host, host));
  }

  async function publishNew(branch: string) {
    await project.run('switch', '--quiet', '--create', branch);
    await project.refresh();
    await eventually(() => assert.equal(page.shown?.branch, branch));
    page.ask({ type: 'publish', repository });
  }

  teardown(async () => {
    letUserAnswer();
    Object.assign(vscode.env, { openExternal });
    page.close();
    await project.close();
  });

  test('shows the commits that its branches have there', async () => {
    const commit = await project.run('rev-parse', 'origin/feature/shop~1');
    page.ask({ type: 'openOnHost', repository, commit });
    await eventually(() => assert.deepEqual(opened, [`${SHOP}/commit/${commit}`]));
    assert.deepEqual(notices, []);

    await project.run('commit', '--quiet', '--allow-empty', '--message=Mine');
    const mine = await project.run('rev-parse', 'HEAD');
    page.ask({ type: 'openOnHost', repository, commit: mine });
    await eventually(() =>
      assert.match(notices[0]?.[0] ?? '', new RegExp(`has ${mine.slice(0, 7)}, as far as`)),
    );
    assert.equal(opened.length, 1);
  });

  test('offers a pull request for a new branch, except for the main one', async () => {
    await publishNew('feature/tax');
    await eventually(() => {
      assert.equal(page.problem, undefined);
      assert.deepEqual(notices, [['“feature/tax” is on GitHub.', 'Create a pull request']]);
    });
    assert.deepEqual(opened, []);

    answer = 'Create a pull request';
    await publishNew('fix/#42');
    await eventually(() => assert.deepEqual(opened, [`${SHOP}/pull/new/fix/%2342`]));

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

  test('has what its host has, with the words of the host', async () => {
    const shop = 'https://gitlab.com/example/web/shop';
    await moveTo(shop, 'gitlab');
    const commit = await project.run('rev-parse', 'origin/main');
    page.ask({ type: 'openOnHost', repository, commit });
    await eventually(() => assert.deepEqual(opened, [`${shop}/-/commit/${commit}`]));

    answer = 'Create a merge request';
    await publishNew('fix/#42');
    const request = '/-/merge_requests/new?merge_request%5Bsource_branch%5D=fix%2F%2342';
    await eventually(() => assert.equal(opened[1], `${shop}${request}`));
    assert.deepEqual(notices, [['“fix/#42” is on GitLab.', answer]]);
  });

  test('asks Gitee to merge into the main branch', async () => {
    const shop = 'https://gitee.com/example/shop';
    await moveTo(shop, 'gitee');
    answer = 'Create a pull request';
    await publishNew('feature/tax');
    const branches = 'example:feature/tax...example:main';
    await eventually(() => assert.deepEqual(opened, [`${shop}/pull/new/${branches}`]));
  });
});
