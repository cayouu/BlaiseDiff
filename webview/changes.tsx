import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import {
  groupNames,
  type FileChange,
  type GroupName,
  type Repository,
  type WebviewMessage,
} from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';
import { isSelectAll } from './keyboard.ts';
import { follow, goTo, selectAll, type Gesture, type Selection } from './selection.ts';

interface ChangesProps {
  repository: Repository;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

/** The changed files that are not committed. */
export function Changes({ repository: { id, groups }, post, t }: ChangesProps) {
  const [chosen, choose] = useState<Selection>();
  const selection = chosen && follow(chosen, pathsOf(groups[chosen.group]));
  const lists = useRef<HTMLElement>(null);
  const rememberFocus = useFocusRescue(lists, groups);

  const visible = groupNames.filter((group) => groups[group].length > 0);
  return (
    <main class="changes" ref={lists} onFocusIn={rememberFocus}>
      {visible.length === 0 && <p role="status">{t('changes.none')}</p>}
      {visible.map((group) => (
        <FileList
          key={group}
          repository={id}
          group={group}
          files={groups[group]}
          selection={selection?.group === group ? selection : undefined}
          onSelect={choose}
          post={post}
          t={t}
        />
      ))}
    </main>
  );
}

const pathsOf = (files: readonly FileChange[]) => files.map(({ path }) => path);

/** What the user can do to files. */
interface Command<Name = 'delete' | 'discard' | 'resolve' | 'stage' | 'unstage'> {
  name: Name;
  icon: string;
  ask: (files: { repository: string; paths: string[] }) => WebviewMessage;
}

interface Commands {
  /** The only one that can also be done to the whole list at once. */
  main: Command<'resolve' | 'stage' | 'unstage'>;
  others: readonly Command[];
}

const commands: Readonly<Record<GroupName, Commands>> = {
  conflicts: {
    main: {
      name: 'resolve',
      icon: 'check',
      ask: (files) => ({ type: 'stage', group: 'conflicts', ...files }),
    },
    others: [],
  },
  staged: {
    main: { name: 'unstage', icon: 'remove', ask: (files) => ({ type: 'unstage', ...files }) },
    others: [],
  },
  unstaged: {
    main: {
      name: 'stage',
      icon: 'add',
      ask: (files) => ({ type: 'stage', group: 'unstaged', ...files }),
    },
    others: [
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
      {
        name: 'delete',
        icon: 'trash',
        ask: (files) => ({ type: 'discard', group: 'untracked', ...files }),
      },
    ],
  },
};

interface FileListProps {
  repository: string;
  group: GroupName;
  files: readonly FileChange[];
  /** What is selected in this list. */
  selection: Selection | undefined;
  onSelect: (selection: Selection) => void;
  post: (message: WebviewMessage) => void;
  t: Translate;
}

function FileList({ repository, group, files, selection, onSelect, post, t }: FileListProps) {
  const paths = pathsOf(files);
  const active = selection?.active ?? paths[0];
  const { main, others } = commands[group];
  const title = `${group}-title`;
  const all = t(`${main.name}.all`);

  const go = (path: string, gesture: Gesture) =>
    onSelect(goTo(path, gesture, group, paths, selection));
  const open = (path: string, pin: boolean) => post({ type: 'open', repository, group, path, pin });

  /** Acts on the whole selection when the file is part of it. */
  const run = (name: string, path: string) => {
    const command = [main, ...others].find((candidate) => candidate.name === name);
    const targets = selection?.paths.has(path) ? [...selection.paths] : [path];
    if (command) post(command.ask({ repository, paths: targets }));
  };

  const onClick = (event: MouseEvent) => {
    const { path, command } = locate(event.target);
    if (path === undefined) return;
    if (command !== undefined) {
      run(command, path);
    } else if (event.shiftKey) {
      go(path, 'extend');
    } else if (event.ctrlKey || event.metaKey) {
      go(path, 'toggle');
    } else if (event.detail <= 1) {
      // Not the second click of a double click, which opens the file for good.
      go(path, 'only');
      open(path, false);
    }
  };

  const onDblClick = ({ target }: MouseEvent) => {
    const { path, command } = locate(target);
    if (path !== undefined && command === undefined) open(path, true);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { row, path, command } = locate(event.target);
    if (!row || path === undefined) return;

    const next = findNext(row, event.key);
    const nextPath = next?.dataset['path'];
    if (next && nextPath !== undefined) {
      go(nextPath, event.shiftKey ? 'extend' : 'only');
      focusRow(next, command);
    } else if (isSelectAll(event)) {
      onSelect(selectAll(group, paths, path));
    } else if (command !== undefined) {
      return; // The key is for the button.
    } else if (event.key === 'Enter') {
      open(path, true);
    } else if (event.key === ' ' && event.ctrlKey) {
      go(path, 'toggle');
    } else if (event.key === ' ') {
      open(path, false);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <section aria-labelledby={title}>
      <header>
        <h2 id={title}>{t(`group.${group}`, { count: files.length })}</h2>
        <Button
          class="icon"
          title={all}
          label={all}
          onPress={() => post(main.ask({ repository, paths }))}
        >
          <Icon name={main.icon} />
        </Button>
      </header>
      <div
        role="grid"
        aria-labelledby={title}
        aria-multiselectable="true"
        data-group={group}
        onClick={onClick}
        onDblClick={onDblClick}
        onKeyDown={onKeyDown}
      >
        {files.map((file) => {
          const isSelected = selection?.paths.has(file.path) ?? false;
          return (
            <FileRow
              key={file.path}
              file={file}
              group={group}
              isActive={file.path === active}
              isSelected={isSelected}
              targets={isSelected && selection ? selection.paths.size : 1}
              t={t}
            />
          );
        })}
      </div>
    </section>
  );
}

interface FileRowProps {
  file: FileChange;
  group: GroupName;
  /** Whether the Tab key goes to this row. */
  isActive: boolean;
  isSelected: boolean;
  /** How many files the buttons act on. */
  targets: number;
  t: Translate;
}

function FileRow({ file, group, isActive, isSelected, targets, t }: FileRowProps) {
  const { path, from = '', status } = file;
  const name = path.slice(path.lastIndexOf('/') + 1);
  const folder = path.slice(0, -name.length - 1);
  const label = t(`status.${status}`, { from });
  const { main, others } = commands[group];
  const tabIndex = isActive ? 0 : -1;

  return (
    <div
      role="row"
      class="file"
      aria-selected={isSelected}
      tabIndex={tabIndex}
      title={`${path}\n${label}`}
      data-path={path}
      data-status={status}
    >
      <span role="gridcell" class="status" aria-label={label}>
        {letters[status]}
      </span>
      <span role="gridcell" class="path">
        <bdi dir="ltr" class="name">
          {name}
        </bdi>{' '}
        <bdi dir="ltr" class="folder">
          {folder}
        </bdi>
      </span>
      {group === 'conflicts' && (
        <span role="gridcell" class="conflict">
          {label}
        </span>
      )}
      <span role="gridcell" class="actions">
        {[...others, main].map((command) => {
          const title = t(`action.${command.name}`, { count: targets });
          return (
            <button
              key={command.name}
              type="button"
              class="icon"
              title={title}
              aria-label={title}
              tabIndex={tabIndex}
              data-command={command.name}
            >
              <Icon name={command.icon} />
            </button>
          );
        })}
      </span>
    </div>
  );
}

/** The letters of Git and of VS Code. */
const letters: Readonly<Record<FileChange['status'], string>> = {
  added: 'A',
  copied: 'C',
  deleted: 'D',
  modified: 'M',
  renamed: 'R',
  typeChanged: 'T',
  untracked: 'U',
  addedByThem: '!',
  addedByUs: '!',
  bothAdded: '!',
  bothDeleted: '!',
  bothModified: '!',
  deletedByThem: '!',
  deletedByUs: '!',
};

/** The row where something happens, and its command if it is on one of its buttons. */
function locate(target: EventTarget | null) {
  const element = target instanceof Element ? target : undefined;
  const row = element?.closest<HTMLElement>('[data-path]');
  const button = element?.closest<HTMLElement>('[data-command]');
  return { row, path: row?.dataset['path'], command: button?.dataset['command'] };
}

/** The row that this key goes to: at the end of the list, the same one. */
function findNext(row: HTMLElement, key: string): HTMLElement | undefined {
  const { parentElement: list, nextElementSibling: after, previousElementSibling: before } = row;
  const targets = new Map([
    ['ArrowDown', after ?? row],
    ['ArrowUp', before ?? row],
    ['Home', list?.firstElementChild],
    ['End', list?.lastElementChild],
  ]);
  const target = targets.get(key);
  return target instanceof HTMLElement ? target : undefined;
}

/** Gives the focus to a row, or to its button for this command. */
function focusRow(row: HTMLElement | null | undefined, command: string | undefined): void {
  const button =
    command === undefined
      ? undefined
      : row?.querySelector<HTMLElement>(`[data-command="${command}"]`);
  (button ?? row)?.focus();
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
  const place = useRef<{ group?: string | undefined; command?: string | undefined }>({});

  useLayoutEffect(() => {
    const isLost = last.current?.isConnected === false;
    if (!isLost || document.activeElement !== document.body || !document.hasFocus()) return;
    const { group, command } = place.current;
    const list = lists.current?.querySelector(`[data-group="${group}"]`) ?? lists.current;
    focusRow(list?.querySelector<HTMLElement>('[data-path][tabindex="0"]'), command);
  }, [groups, lists]);

  return ({ target }) => {
    if (!(target instanceof Element)) return;
    const { row, command } = locate(target);
    last.current = target;
    place.current = { group: row?.parentElement?.dataset['group'], command };
  };
}
