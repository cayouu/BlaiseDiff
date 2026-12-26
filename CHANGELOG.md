# Changelog

## 1.0.2 - 2026-12-26

- **New, two quick ways to the tab**: the blue drop in the title of the Source Control view, which opens the tab on that repository, and the shortcut Ctrl+Alt+G (Cmd+Option+G on a Mac), from anywhere but the terminal.
- **New, the first steps**: a page of the VS Code walkthroughs, in English and French, shows how to open the tab, commit, compare, and put changes aside.
- When you cannot stash because of a conflict, an operation in progress or a repository without a commit, the Stash button now says why.
- Fixed, for screen readers: during a conflict, the buttons that apply and pop a stash had the same name. Each keeps its own, followed by the reason why it is disabled.
- The Q&A link of the Marketplace page leads to the issues on GitHub.

## 1.0.1 - 2026-12-26

- **New, the stash**: put your changes aside from the tab, with a message, and with the untracked files if you want. The stashes are listed below your changed files, and the graph shows each one just above the commit that it was made on. Review its files, then apply it, pop it or drop it. What was staged comes back unstaged, except new files.
- The short hash of each commit stays in the list, however narrow it is. When there is not enough room, the author goes first, then the date.
- Fixed: the list could stay on your previous choice when you chose a branch, searched or asked for a history just as Git finished reading the commits.

## 1.0.0 - 2026-12-26

The first version. In a single tab:

- **Before a commit**: review your changes, stage them, commit, pull and push.
- **After a commit**: follow the graph of the branches, and review the files of any commit.
- **Between two points**: compare two commits, two branches, or your branch with `main`.
- **Among the commits**: search by message, author or hash, or follow the history of a file.
- **From a commit**: check out its branch, or create one that starts there.
- **From an editor**: see which commits changed the selected lines, and which one changed the current line last.

The tab speaks English and French, needs no mouse, and takes the colours of your theme.
