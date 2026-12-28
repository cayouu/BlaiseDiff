# Changelog

## 1.2.3 - 2026-12-28

- **New, delete the merged branches** all at once, from the menu of any of your branches: tick those that you no longer need. BlaiseDiff also finds those that a pull request squashed into a single commit or rebased, and says when commits would no longer be anywhere.
- **New, bring back a file** as it was in a commit, without touching the others: the button is on the row of the file, in a commit, a stash or a comparison. If your own file has changes that Git has nowhere else, BlaiseDiff asks first.
- **New, Spanish**: the tab, the commands, the settings and the first steps. No native speaker has read them yet: if one sounds wrong, please open an issue.
- **BlaiseDiff ya habla español.** Si alguna traducción suena mal, abra una issue.
- The extension is now listed as **BlaiseDiff for Git**. Nothing else changes: the tab, your settings and your shortcuts stay as they are.
- Fixed, mostly on Windows: once Git had failed at a bad moment, VS Code could stop looking at a repository. A revert or a stash made in the tab then did not show until the window reloaded. It now does.

## 1.2.2 - 2026-12-28

- **New, delete a branch of the remote**: right-click its label, such as `origin/my-branch`. BlaiseDiff first looks at what the remote has now, and says how many commits only that branch has. If someone pushes in the meantime, nothing is deleted. The branch that the others are merged into can never go this way.
- **New, rename a branch**, your current one too, from its menu. If you published it, the remote keeps the old name and your pushes still go there: BlaiseDiff says so before you type.
- The menu of your current branch now says why you cannot delete it, instead of leaving the choice out.
- **New, a [guide](https://github.com/cayouu/BlaiseDiff/blob/main/docs/guide.md)**: everything that BlaiseDiff does, step by step, with pictures.
- BlaiseDiff is now on [Open VSX](https://open-vsx.org/extension/blaise-aftiss/blaisediff) too, for the editors made from VS Code.
- On Windows and macOS, a new branch or tag whose name only differs from another one by its case is refused while you type: Git cannot keep both there.
- Fixed, on Windows: an action could fail, and say that the remote cannot be reached, when VS Code was writing the settings of the repository at the same moment. BlaiseDiff now tries again.

## 1.2.1 - 2026-12-27

- **New, beyond GitHub**: open the page of a commit, and create a pull request once you have published a branch, on GitLab, Bitbucket, Azure DevOps and Gitee too.
- **Stage a part of a file**: this was already there, in the diff editor that the tab opens, but nothing said so. The first steps and the page of the extension now do.
- Fixed: the page that creates a pull request did not open on the right branch when its name had a `#`, such as `fix/#42`.

## 1.2.0 - 2026-12-27

- **New, Japanese and simplified Chinese**: the tab, the commands, the settings and the first steps follow the display language of VS Code, with the words that VS Code uses for Git in these languages. No native speaker has read them yet: if one sounds wrong, please open an issue.
- **日本語と簡体字中国語に対応しました。** 不自然な訳があれば、issue でお知らせください。
- **新增日语和简体中文。** 如果发现翻译不当之处，欢迎提交 issue。
- Fixed, for those who type with an input method: the Enter key that accepts a word no longer starts a search or a commit before the word is finished.
- Fixed in the search: Japanese letters that only differ by a mark, such as ハ and バ, are no longer taken for the same one. Wide and narrow letters now match each other.
- Fixed, on Linux and macOS: a stash of the files that you choose could fail when one of them changed again just after you staged it. Nothing was lost.
- BlaiseDiff now works from VS Code 1.104 instead of 1.108, for the editors made from an older VS Code.

## 1.1.0 - 2026-12-27

- **New, a menu in the graph**: right-click a commit, a branch, a tag or a stash, or press Shift+F10, to find all that you can do with it.
- **New, the branches**: merge a branch into yours, rebase yours onto a branch or a commit, delete a branch. Cherry-pick one commit or several, revert a commit, reset your branch. Create, push and delete tags. Whatever could lose your work first says what you would lose.
- **New, after a conflict**: the tab says which commit Git stopped on and how many follow, opens the files in the merge editor of VS Code, then continues, skips the commit or aborts.
- **New, Claude Code for the conflicts**: if you have it, a button opens your own Claude Code with a message that you read before you send it. BlaiseDiff itself sends nothing.
- **New, a forced push**: when Git refuses a push because you rebased or amended the branch, BlaiseDiff offers to force it, unless someone has pushed in the meantime. Never on the branch that the others are merged into.
- **New, commit then push** in one step, from the arrow next to the commit button.
- **New, GitHub**: open a commit there, and create a pull request once you have published a branch.
- **New in the search**: between two dates, and for a text that a commit added or removed.
- **New in the stash**: put aside only the files that you choose.
- A file in conflict now opens in the merge editor of VS Code.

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
