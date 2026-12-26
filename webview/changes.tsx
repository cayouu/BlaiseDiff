import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import { everything } from '../src/core/search.ts';
import {
  groupNames,
  type FileChange,
  type GroupName,
  type Repository,
  type WebviewMessage,
} from '../src/protocol.ts';
import { findStashObstacle } from './commitChoices.ts';
import { Button, Icon } from './controls.tsx';
import { FileList, focusRow, locate, pathsOf, type RowState } from './files.tsx';
import { follow, type Selection } from './selection.ts';

interface ChangesProps {
  repository: Repository;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

/** The changed files that are not committed. */
export function Changes({ repository, post, t }: ChangesProps) {
  const { id, groups } = repository;
  const canStash = findStashObstacle(repository) === undefined;
  /** The selected files are all in the same group. */
  const [chosen, choose] = useState<{ group: GroupName; selection: Selection }>();
  const selection = chosen && follow(chosen.selection, pathsOf(groups[chosen.group]));
  const lists = useRef<HTMLDivElement>(null);
  const rememberFocus = useFocusRescue(lists, groups);

  const visible = groupNames.filter((group) => groups[group].length > 0);
  return (
    <div class="changes" ref={lists} onFocusIn={rememberFocus}>
      {visible.length === 0 && <p role="status">{t('changes.none')}</p>}
      {visible.map((group) => (
        <ChangedFiles
          key={group}
          repository={id}
          group={group}
          canStash={canStash}
          files={groups[group]}
          selection={chosen?.group === group ? selection : undefined}
          onSelect={(next) => choose({ group, selection: next })}
          post={post}
          t={t}
        />
      ))}
    </div>
  );
}

/** What the user can do to files. */
interface Command<
  Name = 'delete' | 'discard' | 'history' | 'resolve' | 'stage' | 'stash' | 'unstage',
> {
  name: Name;
  icon: string;
  /** `paths` are the files to act on, and `path` the one whose button the user pressed. */
  ask: (files: { repository: string; paths: string[] }, path: string) => WebviewMessage;
}

interface Commands {
  /** The only one that can also be done to the whole list at once. */
  main: Command<'resolve' | 'stage' | 'unstage'>;
  others: readonly Command[];
}

/** Shows the commits that changed a file, and only them. */
const history: Command = {
  name: 'history',
  icon: 'history',
  ask: ({ repository }, path) => ({
    type: 'search',
    repository,
    ...everything,
    path,
  }),
};

/** Puts the files aside, and not the others. */
const stash = (group: Exclude<GroupName, 'conflicts'>): Command => ({
  name: 'stash',
  icon: 'git-stash',
  ask: (files) => ({ type: 'stashFiles', group, ...files }),
});

const commands: Readonly<Record<GroupName, Commands>> = {
  conflicts: {
    main: {
      name: 'resolve',
      icon: 'check',
      ask: (files) => ({ type: 'stage', group: 'conflicts', ...files }),
    },
    others: [history],
  },
  staged: {
    main: { name: 'unstage', icon: 'remove', ask: (files) => ({ type: 'unstage', ...files }) },
    others: [history, stash('staged')],
  },
  unstaged: {
    main: {
      name: 'stage',
      icon: 'add',
      ask: (files) => ({ type: 'stage', group: 'unstaged', ...files }),
    },
    others: [
      history,
      stash('unstaged'),
      {
        name: 'discard',
        icon: 'discard',
        ask: (files) => ({ type: 'discard', group: 'unstaged', ...files }),
      },
    ],
  },
  untracked: {
    main: {
      name: 'stage',
      icon: 'add',
      ask: (files) => ({ type: 'stage', group: 'untracked', ...files }),
    },
    others: [
      stash('untracked'),
      {
        name: 'delete',
        icon: 'trash',
        ask: (files) => ({ type: 'discard', group: 'untracked', ...files }),
      },
    ],
  },
};

interface ChangedFilesProps {
  repository: string;
  group: GroupName;
  /** Whether Git can put files aside now. */
  canStash: boolean;
  files: readonly FileChange[];
  /** What is selected in this list. */
  selection: Selection | undefined;
  onSelect: (selection: Selection) => void;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

function ChangedFiles(props: ChangedFilesProps) {
  const { repository, group, canStash, files, selection, onSelect, post, t } = props;
  const { main, others } = commands[group];
  const all = t(`${main.name}.all`);

  /** Acts on the whole selection when the file is part of it. */
  const run = (name: string, path: string) => {
    const command = [main, ...others].find((candidate) => candidate.name === name);
    const paths = selection?.paths.has(path) ? [...selection.paths] : [path];
    if (command) post(command.ask({ repository, paths }, path));
  };

  const renderEnd = useCallback(
    (file: FileChange, row: RowState) => (
      <FileActions file={file} group={group} canStash={canStash} row={row} t={t} />
    ),
    [group, canStash, t],
  );

  return (
    <FileList
      name={group}
      title={t(`group.${group}`, { count: files.length })}
      buttons={
        <Button
          class="icon"
          title={all}
          label={all}
          onPress={() => post(main.ask({ repository, paths: pathsOf(files) }, ''))}
        >
          <Icon name={main.icon} />
        </Button>
      }
      files={files}
      selection={selection}
      onSelect={onSelect}
      onOpen={(path, pin) => post({ type: 'open', repository, group, path, pin })}
      onCommand={run}
      renderEnd={renderEnd}
      t={t}
    />
  );
}

interface FileActionsProps {
  file: FileChange;
  group: GroupName;
  canStash: boolean;
  row: RowState;
  t: Translate;
}

/** The buttons of a file and, if it is in conflict, what each side did to it. */
function FileActions({ file, group, canStash, row, t }: FileActionsProps) {
  const { main, others } = commands[group];
  const { count, tabIndex } = row;
  const shown = [...others, main].filter(({ name }) => canStash || name !== 'stash');
  return (
    <>
      {group === 'conflicts' && (
        <span role="gridcell" class="conflict">
          {t(`status.${file.status}`, { from: file.from ?? '' })}
        </span>
      )}
      <span role="gridcell" class="actions">
        {shown.map(({ name, icon }) => {
          const title =
            name === 'history' ? t('fileHistory.title') : t(`action.${name}`, { count });
          return (
            <button
              key={name}
              type="button"
              class="icon"
              title={title}
              aria-label={title}
              tabIndex={tabIndex}
              data-command={name}
            >
              <Icon name={icon} />
            </button>
          );
        })}
      </span>
    </>
  );
}

/**
 * When the file that has the focus leaves its list, once staged for instance, gives the focus to
 * the one that takes its place. Otherwise, those who use the keyboard would start over each time.
 * Returns what to do each time that an element gets the focus.
 */
function useFocusRescue(
  lists: { readonly current: HTMLElement | null },
  groups: Repository['groups'],
): (event: FocusEvent) => void {
  const last = useRef<Element>(undefined);
  const place = useRef<{ list?: string | undefined; command?: string | undefined }>({});

  useLayoutEffect(() => {
    const isLost = last.current?.isConnected === false;
    if (!isLost || document.activeElement !== document.body || !document.hasFocus()) return;
    const { list, command } = place.current;
    const files = lists.current?.querySelector(`[data-list="${list}"]`) ?? lists.current;
    focusRow(files?.querySelector<HTMLElement>('[data-path][tabindex="0"]'), command);
  }, [groups, lists]);

  return ({ target }) => {
    if (!(target instanceof Element)) return;
    const { row, command } = locate(target);
    last.current = target;
    place.current = { list: row?.parentElement?.dataset['list'], command };
  };
}
