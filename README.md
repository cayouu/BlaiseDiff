# BlaiseDiff for Git

[![CI](https://github.com/cayouu/BlaiseDiff/actions/workflows/ci.yml/badge.svg)](https://github.com/cayouu/BlaiseDiff/actions/workflows/ci.yml)

Your Git changes, your branches and your stashes in a single VS Code tab. Inspired by the _Git Changes_ and _Git Repository_ windows of Visual Studio. Free, open source, no account, no telemetry.

![A tour of the tab: the changes of a file, their commit, a commit of another branch, then the current branch compared with main](docs/tour.gif)

- **One tab for the whole loop**: review, stage, commit, push, compare, merge and rebase, with the branch graph always in sight.
- **It tells you what you would lose before you lose it**: how many commits a rebase applies again, how many files a hard reset erases, and whether someone else has pushed.
- **It works with VS Code, not around it**: changes open in its diff editor, where you can stage a single block or a few lines, conflicts open in its merge editor, and the tab takes the colours of your theme.

**Español**: una extensión de VS Code que reúne en una sola pestaña el gráfico de las ramas, los cambios antes y después de cada commit, el stage, el commit, el push, el stash y el rebase. Gratuita, sin cuenta ni telemetría. Si VS Code está en español, BlaiseDiff también. Si alguna traducción suena mal, abra una [issue](https://github.com/cayouu/BlaiseDiff/issues).

**日本語**: ブランチのグラフ、コミット前後の変更、ステージ、コミット、プッシュ、スタッシュ、リベースを 1 つのタブで行える VS Code 拡張機能です。無料で、アカウント登録もテレメトリもありません。VS Code の表示言語が日本語なら、BlaiseDiff も日本語で表示されます。不自然な訳を見つけたら、[issue](https://github.com/cayouu/BlaiseDiff/issues) でお知らせください。

**简体中文**：这是一个 VS Code 扩展，在一个标签页中即可查看分支图形和每次提交前后的更改，并完成暂存、提交、推送、储藏和变基。免费，私有存储库也不例外；无需帐户，没有遥测。VS Code 的显示语言为简体中文时，BlaiseDiff 也会显示简体中文。如果发现翻译不当之处，欢迎提交 [issue](https://github.com/cayouu/BlaiseDiff/issues)。

## Install

From the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=blaise-aftiss.blaisediff), or in VS Code: press <kbd>Ctrl</kbd>+<kbd>P</kbd> (<kbd>Cmd</kbd>+<kbd>P</kbd> on a Mac) and run `ext install blaise-aftiss.blaisediff`. You need VS Code 1.104 or later, and [Git](https://git-scm.com).

In an editor made from VS Code, such as Cursor, Windsurf or VSCodium, search for BlaiseDiff among the extensions: it is also on [Open VSX](https://open-vsx.org/extension/blaise-aftiss/blaisediff).

The [guide](docs/guide.md) shows everything step by step, with pictures.

A question, a bug or an idea? Open an [issue](https://github.com/cayouu/BlaiseDiff/issues).

## What it does

- **Before a commit**: review your changes, stage them, commit and push, in one step if you want. To stage only a part of a file, open its changes and press the **+** next to a block, or select lines first. _Unstage Selected Ranges_, in the menu of the diff editor, does the opposite.
- **For later**: stash your changes, or only the files that you choose, with a message, and with the untracked files if you want. The graph shows each stash just above the commit that it was made on, with its own shape: review its files, then apply it, pop it or drop it.
- **After a commit**: follow the graph of the branches, all of them or a single one, and review any commit. Your uncommitted changes are its first row, linked to the current commit.
- **Between two points**: compare two commits, two branches, or your branch with `main` since they diverged, like a pull request. The `blaisediff.baseBranch` setting chooses another branch than `main`.
- **Among the commits**: search by message, author or hash, between two dates, or for a text that a commit added or removed. Keep the commits of one author, or follow the history of a file, under its old names too: from a file of the tab, or with _Show File History_ on a file of the explorer or on the tab of an editor.
- **From a commit**: check out its branch, or the commit itself, and create a branch or a tag there. Cherry-pick it, revert it, or reset your branch to it. Bring back one of its files as it was then, without touching the others. Open its page on GitHub, GitLab, Bitbucket, Azure DevOps or Gitee, if it is there.
- **Between branches**: publish a branch, then create its pull request on the same sites. Once it is merged, delete the branch in your repository and on the remote, or all the merged ones at once, even those that were squashed or rebased. Rename a branch, merge one into yours, or rebase yours onto it. When Git stops on conflicts, the tab lists the files, opens them in the merge editor of VS Code, then continues, skips the commit or aborts.
- **From an editor**: select lines and run _Show Line History_ to see only the commits that changed them. With the `blaisediff.inlineBlame` setting, or the _Toggle Inline Blame_ command, the end of the line of the cursor tells which commit changed it last, and its hover leads to that commit in the tab. The setting is off at first, since VS Code has its own (`git.blame.editorDecoration.enabled`).

BlaiseDiff has its own entry in the activity bar: it opens the tab, and lists the repositories that are open, each with its branch. A click on one shows it in the tab. The blue drop in the title of the Source Control view opens the tab too, and so does <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd>. The _First Steps with BlaiseDiff_ page, among the walkthroughs of the Welcome page, shows the rest.

Changes open in the diff editor of VS Code. The details of a commit are beside the list, or below it with the `blaisediff.detailsPosition` setting. Available in English, Spanish, French, Japanese and simplified Chinese: BlaiseDiff follows the display language of VS Code.

Right-click a commit, a branch, a tag or a stash of the graph to find what you can do with it.

### Safety checks

Whatever could lose your work asks for a confirmation, which says what you would lose: how many commits a rebase applies again, which ones the remote already has, or how many changed files a hard reset would erase.

After a rebase or an amended commit, a push has to be forced. BlaiseDiff offers it when Git refuses the push, names both branches, and always lets Git refuse if someone has pushed in the meantime (`--force-with-lease`). It never forces a push on the branch that the others are merged into.

To delete a branch of the remote is to delete it for everyone. BlaiseDiff first looks at what the remote has now, says how many commits only that branch has, and leaves it there if someone has pushed in the meantime. It never deletes the branch that the others are merged into.

### Conflicts, with Claude Code if you have it

If you have [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code), the _Resolve with Claude Code_ button opens it with a message ready to send: what Git was doing, the names of the branches and of the files in conflict, and the request to resolve them without staging or committing anything. You read the message, you send it, with your own account, then you review the result in the tab and continue.

BlaiseDiff itself sends nothing and has no access to your account. Claude Code is a product of Anthropic, with which BlaiseDiff has no link: it reads your repository on its own terms. Everything else in BlaiseDiff works without it.

## What it looks like

The graph of all the branches, with the details of a commit beside it:

![On the left, the graph of the branches. On the right, a merge commit with its tag, its author, its hash, its two parents and the file that it changed](docs/commit.png)

A stash, just above the commit that it was made on:

![On the left, two stashes in the graph, drawn as squares. On the right, one of them with its files and the Apply, Pop and Drop buttons](docs/stash.png)

Your branch compared with `main`, like a pull request. The colours of the tab are those of your theme, high contrast included:

![In a light theme. On the left, the two branches to compare and the four files that differ. On the right, the changes of one of these files](docs/compare.png)

In Japanese, then in simplified Chinese:

![The tab in Japanese. On the left, the graph of the branches. On the right, the message of the commit, then the staged, changed and untracked files](docs/japanese.png)

![The same tab in simplified Chinese, with the changes of a similar repository](docs/chinese.png)

These two translations and the Spanish one have not been read by a native speaker yet. If one sounds wrong, please open an [issue](https://github.com/cayouu/BlaiseDiff/issues): the messages are in [`l10n/`](l10n).

## Keyboard

| Key                                             | What it does                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd>     | Opens the tab, from anywhere but the terminal (<kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>G</kbd> on a Mac) |
| <kbd>Ctrl</kbd>+<kbd>F</kbd>                    | Goes to the search field (<kbd>Cmd</kbd> on a Mac)                                                     |
| <kbd>Enter</kbd> in the search field            | Searches at once                                                                                       |
| <kbd>Esc</kbd> in the search field              | Clears the words, and goes back to the list                                                            |
| <kbd>↑</kbd> <kbd>↓</kbd> in the list           | Goes to the next commit; with Shift, compares the two ends                                             |
| <kbd>Enter</kbd> in the list                    | Goes to the files of the commit                                                                        |
| <kbd>↑</kbd> <kbd>↓</kbd> in the files          | Goes to the next file; with Shift, selects up to it                                                    |
| <kbd>Enter</kbd> in the files                   | Opens the changes of the file, to stay open                                                            |
| <kbd>Space</kbd> in the files                   | Opens them until another file opens; with Ctrl, selects the file or not                                |
| <kbd>Esc</kbd> in the files                     | Goes back to the list                                                                                  |
| <kbd>Ctrl</kbd>+<kbd>C</kbd> in the list        | Copies the hash of the commit                                                                          |
| <kbd>Shift</kbd>+<kbd>F10</kbd> in the list     | Opens the menu of the commit, like the Menu key                                                        |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> in the message | Commits, like the first button under it                                                                |

The Tab key reaches everything else: nothing in the tab needs a mouse.

## Development

You need Git, [Node.js](https://nodejs.org) 24.5 or later and VS Code 1.104 or later. Run `npm install`, then press F5 in VS Code: a new window opens a test repository with the BlaiseDiff tab.

| Command                  | What it does                                                           |
| ------------------------ | ---------------------------------------------------------------------- |
| `npm run check`          | Checks the format, the code, the styles and the types                  |
| `npm test`               | Runs the tests of the code and of the page, with real Git repositories |
| `npm run test:extension` | Runs the tests inside VS Code, in each of its five languages           |
| `npm run bench`          | Shows the tab in a browser, with simulated data                        |
| `npm run fixtures`       | Makes test repositories in `.fixtures/`, to try the extension on them  |
| `npm run package`        | Makes the `.vsix` file, in `dist/`                                     |

Set `VSCODE_VERSION`, for instance to `1.104.0`, to test inside another version of VS Code.

The extension has two halves, which only exchange the messages of [`src/protocol.ts`](src/protocol.ts):

| Folder     | Role                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `src/`     | The extension host: Git (`git/`), the tab (`panel/`), the list of the activity bar (`sidebar/`) and the shared code (`core/`) |
| `webview/` | What the tab shows, with [Preact](https://preactjs.com)                                                                       |
| `l10n/`    | The messages, in each language                                                                                                |
| `media/`   | The logo, its drop for the activity bar and for the tab, and the first steps (`walkthrough/`), in each language               |
| `bench/`   | The test bench                                                                                                                |
| `docs/`    | The [guide](docs/guide.md), and the pictures of this page                                                                     |

### Release

A pull request first sets the version in `package.json` and says what changed in [`CHANGELOG.md`](CHANGELOG.md). A tag such as `v1.0.0`, on a commit of `main` and with the version of `package.json`, then starts the [release workflow](.github/workflows/release.yml). It runs the jobs of the CI on that commit, then publishes the package that they made to the Visual Studio Marketplace. Last, it makes a [release](https://github.com/cayouu/BlaiseDiff/releases) on GitHub, with the same package and what the changelog says of the version. When the `OPEN_VSX` variable of the repository is `true`, the package also goes to [Open VSX](https://open-vsx.org).

No token is stored. The workflow uses [trusted publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension): GitHub signs which workflow runs, and the Marketplace accepts it if the `blaise-aftiss` publisher has a policy for this repository, the `release.yml` workflow and the `marketplace` environment. Open VSX does the same with a [trusted publisher](https://github.com/eclipse/openvsx/wiki/Trusted-Publishing) for the `open-vsx` environment, once a first version is there.

## License

[MIT](LICENSE). BlaiseDiff includes [Preact](https://github.com/preactjs/preact) (MIT) and the [Codicons](https://github.com/microsoft/vscode-codicons) of Microsoft (CC BY 4.0).

Git is a trademark of Software Freedom Conservancy, Inc., with which BlaiseDiff has no link.
