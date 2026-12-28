# The BlaiseDiff guide

Everything that BlaiseDiff does, step by step, with pictures. This guide is about version 1.2.3.

The pictures show an invented repository, `bookshop`, in the default dark theme of VS Code: yours will have the colours of your theme. On a Mac, press <kbd>Cmd</kbd> where the guide says <kbd>Ctrl</kbd>.

**I want to…**

| Branches                                                        | Changes and commits                                 | History                                             |
| --------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------- |
| [Go from one branch to another](#go-from-one-branch-to-another) | [See what I changed](#see-what-you-changed)         | [Read a commit](#read-a-commit)                     |
| [Create a branch](#create-a-branch)                             | [Stage files, or a part of one](#stage-files)       | [Search the commits](#search-the-commits)           |
| [Publish a branch](#publish-a-branch-and-create-a-pull-request) | [Commit](#commit)                                   | [See the history of a file](#the-history-of-a-file) |
| [Rename a branch](#rename-a-branch)                             | [Force a push](#a-forced-push)                      | [Create a tag](#tags)                               |
| [Delete a branch](#delete-a-branch)                             | [Correct the last commit](#correct-the-last-commit) | [See who changed a line](#who-changed-a-line)       |
| [Merge a branch](#merge-a-branch-into-yours)                    | [Throw changes away](#throw-changes-away)           | [Compare two branches](#compare-two-branches)       |
| [Rebase a branch](#rebase-your-branch)                          | [Put changes aside](#put-changes-aside-the-stash)   | [Compare two commits](#compare-two-commits)         |
| [Resolve conflicts](#resolve-conflicts)                         | [Fetch, pull and push](#fetch-pull-and-push)        | [Take, undo or go back to a commit](#from-a-commit) |
| [Delete the merged branches](#delete-all-the-merged-branches)   | [Bring back a file](#bring-back-a-file)             | [Change the settings](#settings)                    |

## Open the tab

Any of these opens it:

- the drop in the activity bar, which also lists the repositories that are open;
- the blue drop in the title of the Source Control view;
- <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd> (<kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>G</kbd> on a Mac), from anywhere but the terminal;
- _BlaiseDiff: Open_, in the Command Palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>).

![The Source Control view, with the blue drop of BlaiseDiff in its title](guide/source-control.png)

The tab has four parts:

![On the left, the list of repositories. In the middle, the graph of the branches. On the right, the message of the commit and the changed files](guide/open.png)

1. **The list of repositories**, beside the activity bar. Each one has its branch, and how many commits it has to push (↑) or to pull (↓). A click on one shows it in the tab.
2. **The toolbar**, at the top: the repository, the current branch, _Compare_, the branches shown, then _Fetch_, _Pull_ and _Push_.
3. **The graph**, with the newest commits first. Its first row, _Uncommitted changes_, is your work in progress.
4. **The details** of the row that you selected: your changed files, a commit, a stash or a comparison.

In the graph, each commit can have labels:

| Label                  | What it is                                                      |
| ---------------------- | --------------------------------------------------------------- |
| A filled one, with a ✓ | Your current branch                                             |
| A branch               | Another branch of your repository                               |
| A cloud                | A branch of the remote, such as `origin/main`                   |
| A tag                  | A tag                                                           |
| A dashed one           | A stash, drawn as a square just above the commit it was made on |

**Right-click is the way to almost everything.** Right-click a label to act on that branch, tag or stash. Right-click the rest of the row to act on the commit.

## Go from one branch to another

1. Find the label of the branch in the graph.
2. Right-click it, then choose **Checkout**.

![The menu of the branch main, with Checkout, Merge, Rebase, Compare, Show only this branch, Copy the name, Rename the branch, Delete the branch and Delete the merged branches](guide/branch-menu.png)

The ✓ moves to that branch, and so does its name in the toolbar:

![The toolbar and the label with a check mark both say main](guide/checkout-done.png)

If you have changes that are not committed, Git keeps them when it can. When the checkout would overwrite them, it stops and nothing is lost: commit them, [stash them](#put-changes-aside-the-stash) or [throw them away](#throw-changes-away), then try again.

### Go to a branch that is only on the remote

Do the same on a label with a cloud, such as `origin/feat/wishlist`. BlaiseDiff creates the local branch, which follows the remote one, and moves to it:

![feat/wishlist is now the current branch, on the same commit as origin/feat/wishlist](guide/checkout-remote.png)

If you already have a local branch of that name, you go to it. When it is not on the same commit as the remote one, a message says so: [pull](#fetch-pull-and-push) to catch up.

### Go to a commit

Select a commit, then press **Checkout** in its details.

- If a branch is on that commit, you go to the branch.
- If there are several, BlaiseDiff asks which one:

  ![A list with the branches docs/shipping and release/0.2, then the commit itself](guide/checkout-choices.png)

- If there is none, BlaiseDiff warns you that HEAD will be detached. You can look around and build that version, but [create a branch](#create-a-branch) before you commit there.

  ![The question before a checkout of a commit that has no branch](guide/checkout-detached.png)

## Create a branch

1. Select the commit where the branch must start. For a branch from `main`, that is the commit with the `main` label.
2. Press **New branch…** in its details, or right-click the commit and choose **New branch…**
3. Type the name, then press <kbd>Enter</kbd>.

![The name feat/gift cards is typed, and the message says that the branch will be named feat/gift-cards](guide/new-branch.png)

Git does not allow some characters, such as spaces: BlaiseDiff replaces them, and shows the name that you will get. You are then on the new branch.

## Publish a branch, and create a pull request

A new branch is only on your computer. As long as it is not on the remote, the _Push_ button becomes **Publish the branch**:

![The buttons Fetch, Pull and Publish the branch, at the end of the toolbar](guide/publish-button.png)

Once it is published, BlaiseDiff offers to create the pull request, or the merge request on GitLab. The button opens the page of the site in your browser, with the right branch:

![The message: feat/gift-cards is on GitHub, with the button Create a pull request](guide/publish.png)

It works with GitHub, GitLab, Bitbucket, Azure DevOps and Gitee.

## Rename a branch

1. Right-click the label of the branch, your current one too, then choose **Rename the branch…**
2. Change the name, then press <kbd>Enter</kbd>.

![The name feat/discount-codes, ready to be changed. The box says that the remote keeps origin/feat/discount-codes, and that your pushes still go there](guide/rename-branch.png)

Only the branch of your repository changes. If you published it, the remote keeps the old name, and your pushes still go there.

To have the new name on the remote too, [delete the remote branch](#delete-a-branch-of-the-remote), check out your branch, then press **Publish the branch**. If a pull request is open from the old name, wait until it is merged: the site would close it.

## Delete a branch

1. If you are on that branch, go to another one first: Git cannot delete the branch that you are on.
2. Right-click the label of the branch, then choose **Delete the branch…**
3. Confirm.

![The question: Delete the branch fix/rounding? Only in your repository: if you published it, the remote keeps it](guide/delete-branch.png)

If the branch has commits that are nowhere else, a second question tells you how many you would lose:

![The question: 2 commits are only on spike/search. Delete it anyway?](guide/delete-branch-lost.png)

**_Delete the branch…_ is greyed?** It is your current branch, the one with a ✓: check out another one, then come back. When a choice is greyed, leave the pointer on it to read why.

![The menu of the current branch: Show only this branch, Copy the name, Rename the branch, Delete the branch, which is greyed, then Delete the merged branches](guide/current-branch-menu.png)

### Delete all the merged branches

To clean up your repository, right-click the label of any of your branches, then choose **Delete the merged branches…** BlaiseDiff lists those whose changes are already in the main branch. Tick those that you no longer need, then press **OK**:

![The list: docs/contributing, merged as a single commit, and fix/rounding, merged. Both are ticked](guide/merged-branches.png)

- **Merged**: the main branch has the commits of the branch themselves.
- **Merged under other hashes** and **Merged as a single commit**: a pull request merged with _Rebase_ or _Squash_ makes new commits. The main branch has the same changes, but the commits of your branch are nowhere else, so a question says how many go away:

  ![The question: Delete 2 branches? main has what they changed, in other commits. 2 commits will no longer be on any branch or tag](guide/merged-branches-lost.png)

- The list never has the main branch, nor a branch that you are on, here or in another folder.
- A branch is missing? Press **Fetch** first: BlaiseDiff only knows what your last fetch brought. It also leaves out a branch when it is not sure, for instance if the pull request changed after your last push.
- Only your repository changes: the remote keeps its branches.

### Delete a branch of the remote

Once a pull request is merged, its branch is often still on the remote. To delete it there too:

1. Right-click its label, the one with a cloud, then choose **Delete the remote branch…**

   ![The menu of origin/fix/rounding, with Delete the remote branch at the end](guide/remote-branch-menu.png)

2. Read the question, then confirm. **The branch goes away for everyone**, not only for you.

   ![The question: Delete the branch fix/rounding on origin? You will lose no commit: another branch or a tag has them all](guide/delete-remote-branch.png)

Your local branch of the same name stays: delete it as above.

If the remote branch has commits that are nowhere else, the question tells you how many would be lost, for everyone:

![The question: Delete the branch feat/wishlist on origin? 2 commits will no longer be on any branch or tag](guide/delete-remote-branch-lost.png)

- BlaiseDiff looks at the remote before it asks: the number is right even if you have not fetched for a while.
- After a pull request merged with _Squash_ or _Rebase_, the commits of its branch are counted too: `main` has the same changes, but in new commits.
- If someone pushes to the branch while you read the question, nothing is deleted.
- If the remote no longer has the branch, BlaiseDiff offers to remove its label from your graph.
- The branch that the others are merged into, such as `origin/main`, can never be deleted this way: the choice is greyed.

## Show a single branch

With many branches, the graph becomes busy. To see the commits of only one of them, use the list of branches in the toolbar, or right-click its label and choose **Show only this branch**.

![The graph with only the commits of main](guide/filter.png)

This changes only what you see: you stay on your branch. **All branches**, at the top of the list, or **Show all the branches**, in the menu, brings the others back.

## See what you changed

Select **Uncommitted changes**, the first row of the graph. Your files are in groups:

| Group           | What it has                                                             |
| --------------- | ----------------------------------------------------------------------- |
| **In conflict** | The files where Git needs you: see [conflicts](#resolve-conflicts)      |
| **Staged**      | What will be in the next commit                                         |
| **Modified**    | What you changed since, and did not stage. A file can be in both groups |
| **Untracked**   | New files, which Git does not follow yet                                |

![The groups Staged, Modified and Untracked, with the buttons of the file Cart.cs](guide/files.png)

A click on a file opens its changes in the diff editor of VS Code, beside the tab. The next file takes its place, unless you double-click: then it stays open.

The buttons at the end of the row appear when you point at it. From left to right, on a modified file: its history, stash this file only, discard its changes, stage it.

To act on several files at once, select them with <kbd>Ctrl</kbd>+click, <kbd>Shift</kbd>+click or <kbd>Ctrl</kbd>+<kbd>A</kbd>, then press the button of any of them.

## Stage files

- **A file**: press the **+** of its row. The **−** takes it back.
- **A whole group**: press the **+** or the **−** beside its title.
- **A part of a file**: click the file to open its changes, then press the **+** next to a block. If you select lines first, only those lines are staged.

![The diff editor, with the buttons Revert Block and Stage Block next to each block that changed](guide/stage-block.png)

To unstage a part of a file, open it from the _Staged_ group, select the lines, then choose _Unstage Selected Ranges_ in the menu of the diff editor.

## Commit

1. Write the message. BlaiseDiff keeps it if you go elsewhere before you commit.
2. Press **Commit staged**, or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>.

![The message, the button Commit staged with its menu open, and the buttons Commit all and Stash](guide/commit.png)

| Button            | What it commits                                                  |
| ----------------- | ---------------------------------------------------------------- |
| **Commit staged** | Only what is staged                                              |
| **Commit all**    | Everything, staged or not, with the untracked files              |
| **The arrow**     | The same two choices, **then pushes**, or publishes a new branch |

When nothing is staged, the only button is **Commit all**.

BlaiseDiff asks first when a file of the commit has unsaved changes in an editor, or when the branch is protected by the `git.branchProtection` setting of VS Code.

### Correct the last commit

Check **Amend the last commit**. If you had not written anything, its message comes back. Then you can:

- change the message, with nothing staged: the button becomes **Change only the message**;
- add files that you forgot: stage them, then commit.

If the commit is already on the remote, a note says that the next push will have to be [forced](#a-forced-push).

## Throw changes away

- **A modified file**: press the curved arrow of its row (_Discard the changes_), then confirm. You cannot undo this.
- **An untracked file**: press the bin of its row. Git has no copy of it, but it goes to the trash of your computer. If there is no trash, the question says so.

Not sure? [Stash](#put-changes-aside-the-stash) instead: you can bring the changes back later.

## Fetch, pull and push

![The toolbar: the repository, the branch with one commit to push, Compare, the list of branches, then Fetch, Pull and Push](guide/toolbar.png)

| Button    | What it does                                                                     |
| --------- | -------------------------------------------------------------------------------- |
| **Fetch** | Looks for new commits on the remote. Neither your files nor your branches change |
| **Pull**  | Brings the new commits of the remote branch into yours                           |
| **Push**  | Sends your commits. It is disabled when there is nothing to send                 |

Next to the name of the branch, **↑ 1** means one commit to push, and **↓ 1** one commit to pull, as far as your last fetch knows.

If your branch and the remote one both have new commits, a pull asks how to bring them together:

- **Merge** adds a commit that joins them;
- **Rebase** puts your commits after those of the remote.

Your choice is kept for this repository, in the `pull.rebase` setting of Git.

### A forced push

After a [rebase](#rebase-your-branch) or an [amended commit](#correct-the-last-commit), Git refuses a normal push, because the remote still has the old commits. BlaiseDiff then offers to force it, and says what will be replaced:

![The question before a forced push, with the number of commits that will be replaced](guide/force-push.png)

Two limits protect the others: Git refuses if someone has pushed in the meantime, and BlaiseDiff never forces a push on the branch that the others are merged into, such as `main`.

## Merge a branch into yours

1. [Go to the branch](#go-from-one-branch-to-another) that must receive the commits, for example `main`.
2. Right-click the label of the other branch, then choose **Merge into main**.

The merge starts at once. If your branch has no commit of its own since the other one started, Git only moves it forward, without a merge commit. If Git stops, see [conflicts](#resolve-conflicts).

## Rebase your branch

A rebase puts the commits of your branch after those of another one, as if you had just started it.

1. Go to the branch to move, for example `feat/discount-codes`.
2. Right-click the label of the other branch, for example `main`, then choose **Rebase feat/discount-codes onto main…**
3. Read what will change, then confirm.

![The question before a rebase: 2 commits will be applied again, and 1 of them is already on the remote](guide/rebase.png)

The question tells you:

- how many commits Git applies again, with new hashes;
- how many merge commits go away;
- how many commits are already on the remote, which means a [forced push](#a-forced-push) later;
- whether you have changes that are not committed. Git puts them aside, then brings them back.

If you have the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension, a second button does the same rebase, and opens Claude Code if there are conflicts.

Once it is done, your commits come after those of `main`. The old ones stay on the remote until you push:

![The graph after the rebase: the two commits of feat/discount-codes are above main](guide/rebased.png)

## Resolve conflicts

When two branches changed the same lines, Git stops and waits for you. The tab says what is in progress, on which commit, and how many follow:

![A banner says that a rebase is in progress, with the buttons Resolve with Claude Code, Continue, Skip this commit and Abort. The file Cart.cs is in the group In conflict](guide/conflicts.png)

1. Click a file of the **In conflict** group. It opens in the merge editor of VS Code.
2. Choose _Accept Current_, _Accept Incoming_ or _Accept Combination_ above each conflict, or type the result yourself, at the bottom.
3. Press _Complete Merge_.

   ![The merge editor of VS Code: the two versions at the top, the result at the bottom](guide/merge-editor.png)

4. If the file is still in the group, press the ✓ of its row (_Mark as resolved, and stage_). BlaiseDiff warns you if conflict markers are left in it.
5. When no conflict is left, press **Continue**. For a merge, there is no such button: commit to finish it, with the message that Git has prepared.

![No file is in conflict any more, and the button Continue is enabled](guide/conflicts-resolved.png)

| Button                       | What it does                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Continue**                 | Goes on with the next commit                                                                            |
| **Skip this commit**         | Goes on without this commit: your branch will not have what it changes                                  |
| **Abort**                    | Puts your branch back where it was before you started                                                   |
| **Resolve with Claude Code** | If you have it, opens Claude Code with a message about these conflicts. Nothing goes before you send it |

Not sure? **Abort**: you lose only what you did to resolve the conflicts.

A [stash](#put-changes-aside-the-stash) that you bring back can also stop on conflicts. There is nothing to continue nor to abort then: resolve the files and stage them. The stash is still there, until you drop it.

## Put changes aside: the stash

A stash keeps your changes for later and gives you clean files, to change branch for instance.

**To make one**, select _Uncommitted changes_, write a message if you want, then press **Stash**. Check _Stash the untracked files too_ if you have new files.

![The message Discount in the cart, to finish, the box Stash the untracked files too checked, and the button Stash](guide/stash-form.png)

To put aside only some files, select them and press the stash button of one of them.

**To find it again**, look for the square in the graph, just above the commit it was made on, or for the _Stashes_ list under your changed files. Select it to see its files:

![A stash selected in the graph. On the right, its date, its branch, the commit it was made on, its files and the buttons Apply, Pop and Drop](guide/stash.png)

| Button    | What it does                                                                  |
| --------- | ----------------------------------------------------------------------------- |
| **Apply** | Brings the changes back, and keeps the stash                                  |
| **Pop**   | Brings the changes back, then deletes the stash, unless there are conflicts   |
| **Drop**  | Deletes the stash and its changes, after a confirmation. You cannot undo this |

You can apply a stash on another branch than the one it was made on.

## Read a commit

Select a commit to see its details:

![A commit with its label, its author, its hash, its parent, its message, then the two files that it changed](guide/details.png)

- The funnel next to the author shows only the commits of that author.
- The two sheets next to the hash copy it. <kbd>Ctrl</kbd>+<kbd>C</kbd> in the list does it too.
- The hash of a parent leads to it. A merge has several: a list lets you choose which one to compare with.
- A click on a file opens its changes. The button at the end of the _Files_ title opens those of all the files.

### Bring back a file

To take a single file as it was in a commit, and leave everything else as it is:

1. Select the commit, then point at the row of the file.
2. Press the screen with an arrow, _Bring back this file as it is in…_

![The row of src/Cart.cs in a commit, with the button that brings the file back, then the clock of its history](guide/restore-button.png)

The file on your disk is now the one of that commit, among your **Modified** files: look at it, then commit it, or [discard](#throw-changes-away) it to go back.

If your own file has changes that Git has nowhere else, a question comes first:

![The question: Replace Cart.cs with the one of 016b208? Your file has changes that are neither committed nor staged: they will be lost](guide/restore-file.png)

- If the commit deleted the file, you get it as it was just before.
- The same button is on the files of a [stash](#put-changes-aside-the-stash) and of a [comparison](#compare-two-branches). There, it takes the version of the _After_ side or, when that is your working tree, the one of the _Before_ side.

## From a commit

Right-click a commit, or press **…** in its details:

![The menu of a commit: Checkout, New branch, New tag, Cherry-pick, Revert, Rebase, Reset, Compare with the working tree, Copy the hash, Open on GitHub](guide/commit-menu.png)

| Action                            | What it does                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Checkout**                      | [Goes to the commit](#go-to-a-commit), or to its branch                                                   |
| **New branch…**, **New tag…**     | Creates a [branch](#create-a-branch) or a [tag](#tags) there                                              |
| **Cherry-pick into…**             | Copies this commit to your branch                                                                         |
| **Revert with a new commit**      | Adds a commit that undoes this one. The history keeps both: this is the way to undo what you have pushed  |
| **Rebase… onto this commit…**     | [Rebases](#rebase-your-branch) your branch, but onto this commit                                          |
| **Reset… to this commit…**        | [Moves your branch](#go-back-to-a-commit-reset) back to this commit                                       |
| **Compare with the working tree** | Shows what differs between this commit and your files                                                     |
| **Copy the hash**                 | Copies the full hash                                                                                      |
| **Open on GitHub**                | Opens the page of the commit, on GitHub or on [another site](#publish-a-branch-and-create-a-pull-request) |

**To cherry-pick several commits**, select two of them with <kbd>Ctrl</kbd>+click, then right-click. BlaiseDiff asks whether you want only these two, or all those from one to the other.

A merge commit can be neither cherry-picked nor reverted from the tab.

### Go back to a commit: reset

**Reset** moves your branch to the commit that you chose. Then you say what becomes of your files:

![The three choices: soft, mixed and hard](guide/reset.png)

| Choice    | The commits after it | Their changes                       |
| --------- | -------------------- | ----------------------------------- |
| **Soft**  | Leave the branch     | Stay in your files, staged          |
| **Mixed** | Leave the branch     | Stay in your files, not staged      |
| **Hard**  | Leave the branch     | Go away, like your work in progress |

_Hard_ is the only one that loses work, so it first says what:

![The question before a hard reset: 2 files have changes that will be lost, and 1 commit will no longer be on any branch](guide/reset-hard.png)

## Tags

**To create one**, right-click a commit, choose **New tag…**, then type its name and, if you want, a message.

![The name v0.3.0 typed for a new tag](guide/new-tag.png)

**To push or delete one**, right-click its label:

![The menu of the tag v0.2.0: Copy the name, Push the tag, Delete the tag](guide/tag-menu.png)

A normal push does not send your tags: use **Push the tag**. **Delete the tag…** deletes it only in your repository.

## Compare two branches

Press **Compare** in the toolbar. BlaiseDiff compares your branch with the main one of the remote:

![The comparison of origin/main and feat/discount-codes: the two files that differ, and the changes of one of them](guide/compare.png)

- Choose other branches in the **Before** and **After** lists. _After_ also has your working tree, with what is not committed yet.
- The two arrows swap the sides.
- **Since their common ancestor, like a pull request** shows only what your branch brings. Without it, you also see what the other branch did in the meantime.

You can also right-click the label of a branch and choose **Compare with…** your current branch.

BlaiseDiff finds the main branch by itself. If yours is another one, such as `origin/develop`, write it in the `blaisediff.baseBranch` [setting](#settings).

### Compare two commits

Select a commit, then <kbd>Ctrl</kbd>+click another one:

![Two commits selected in the graph, and the three files that differ between them](guide/compare-two.png)

## Search the commits

<kbd>Ctrl</kbd>+<kbd>F</kbd> goes to the search field. Type words of the message, the name of an author or the start of a hash:

![The word wish finds two commits](guide/search-words.png)

The button at the end of the field adds two dates and **Text added or removed**. This last one finds the commits that added a text to a file or removed it, here `Math.Round`. It respects the case, and can take a while in a large repository.

![A single commit added or removed the text Math.Round](guide/search.png)

The search looks in all the branches, or in the only one that you [show](#show-a-single-branch).

## The history of a file

To see only the commits that changed a file, even under its old names:

- press the clock on the row of the file, in the tab;
- or right-click the file in the explorer, or the tab of its editor, then choose **Show File History**.

![The four commits that changed src/Cart.cs](guide/file-history.png)

The **×** next to the name of the file brings all the commits back.

### The history of a few lines

Select lines in an editor, right-click them, then choose **Show Line History**:

![The three commits that changed the lines 14 to 15 of src/Cart.cs](guide/line-history.png)

## Who changed a line

Run _BlaiseDiff: Toggle Inline Blame_ in the Command Palette. The end of the line where your cursor is then says who changed it last, when, and in which commit. Point at it to go to that commit in the tab, or to the history of the line:

![At the end of a line of code: Chloe Nguyen, yesterday, fix: never give a negative total. Above it, the links Show in BlaiseDiff and History of the line](guide/inline-blame-hover.png)

It is off at first, because VS Code has its own (`git.blame.editorDecoration.enabled`). Turn on only one of them.

## Settings

Open the settings of VS Code (<kbd>Ctrl</kbd>+<kbd>,</kbd>), then search for `blaisediff`:

| Setting                      | What it does                                                                                                           | At first |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------- |
| `blaisediff.baseBranch`      | The main branch, to compare yours with. When it is empty: the default branch of the remote, or else `main` or `master` | empty    |
| `blaisediff.detailsPosition` | Where the details are: `beside` the graph, or always `below` it. In a narrow tab, they are always below                | `beside` |
| `blaisediff.inlineBlame`     | Shows [who changed the line](#who-changed-a-line) of the cursor                                                        | `false`  |

BlaiseDiff follows the display language of VS Code: English, Spanish, French, Japanese or simplified Chinese. In another language, it is in English.

The whole tab works without a mouse: see the [keyboard table](../README.md#keyboard).

## When something goes wrong

A message says what happened, and has the answer of Git in its details. The most common ones:

| Message                                                                    | What to do                                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Git stopped because it would overwrite changes that you have not committed | [Commit](#commit), [stash](#put-changes-aside-the-stash) or [discard](#throw-changes-away) them, then try again     |
| The remote branch has commits that you do not have                         | [Pull](#fetch-pull-and-push), then push again                                                                       |
| Someone has pushed in the meantime                                         | [Fetch](#fetch-pull-and-push), look at their commits, then try again                                                |
| Another Git command is running in this repository                          | Wait for it to finish, then try again                                                                               |
| Git does not know who you are                                              | In a terminal: `git config --global user.name "Your Name"`, then `git config --global user.email "you@example.com"` |
| The remote refused your account                                            | Check that you are signed in, and that you may use this repository                                                  |
| Another operation is in progress                                           | [Finish it or abort it](#resolve-conflicts) first                                                                   |

BlaiseDiff needs a folder that you trust, on your disk, and [Git](https://git-scm.com).

A question, a bug or an idea? Open an [issue](https://github.com/cayouu/BlaiseDiff/issues).
