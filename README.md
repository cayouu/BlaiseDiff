# BlaiseDiff

[![CI](https://github.com/cayouu/BlaiseDiff/actions/workflows/ci.yml/badge.svg)](https://github.com/cayouu/BlaiseDiff/actions/workflows/ci.yml)

A VS Code extension that shows your Git changes before and after each commit, with the branch graph, in a single tab. Inspired by the _Git Changes_ and _Git Repository_ windows of Visual Studio.

> **Status: under construction.** The tab already lets you review your changes, commit, pull and push, follow the graph of the branches, review any commit, and compare commits, branches and your files. Nothing is on the Marketplace yet.

## What it will do

- **Before a commit**: review your changes, stage them, commit and push.
- **After a commit**: follow the graph of the branches, all of them or a single one, and review any commit. Your uncommitted changes are its first row, linked to the current commit.
- **Between two points**: compare two commits, two branches, or your branch with `main` since they diverged, like a pull request. The `blaisediff.baseBranch` setting chooses another branch than `main`.

Changes open in the diff editor of VS Code. The tab speaks English and French. No account, no telemetry.

## Development

You need Git, [Node.js](https://nodejs.org) 24.5 or later and VS Code 1.108 or later. Run `npm install`, then press F5 in VS Code: a new window opens a test repository with the BlaiseDiff tab.

| Command                  | What it does                                                           |
| ------------------------ | ---------------------------------------------------------------------- |
| `npm run check`          | Checks the format, the code, the styles and the types                  |
| `npm test`               | Runs the tests of the code and of the page, with real Git repositories |
| `npm run test:extension` | Runs the tests inside VS Code, in English then in French               |
| `npm run bench`          | Shows the tab in a browser, with simulated data                        |
| `npm run fixtures`       | Makes test repositories in `.fixtures/`, to try the extension on them  |
| `npm run package`        | Makes the `.vsix` file, in `dist/`                                     |

Set `VSCODE_VERSION`, for instance to `1.108.0`, to test inside another version of VS Code.

The extension has two halves, which only exchange the messages of [`src/protocol.ts`](src/protocol.ts):

| Folder     | Role                                                                               |
| ---------- | ---------------------------------------------------------------------------------- |
| `src/`     | The extension host: Git (`git/`), the tab (`panel/`) and the shared code (`core/`) |
| `webview/` | What the tab shows, with [Preact](https://preactjs.com)                            |
| `l10n/`    | The messages, in each language                                                     |
| `bench/`   | The test bench                                                                     |

## License

[MIT](LICENSE). BlaiseDiff includes [Preact](https://github.com/preactjs/preact) (MIT) and the [Codicons](https://github.com/microsoft/vscode-codicons) of Microsoft (CC BY 4.0).
