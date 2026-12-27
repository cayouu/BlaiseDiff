import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { FileChange } from '../src/protocol.ts';
import { isSelectAll } from './keyboard.ts';
import { goTo, selectAll, type Gesture, type Selection } from './selection.ts';

interface FileListProps<File extends FileChange> {
  /** Identifies the list in the page. */
  name: string;
  title: string;
  /** What acts on the whole list, next to its title. */
  buttons: ComponentChildren;
  files: readonly File[];
  selection: Selection | undefined;
  onSelect: (selection: Selection) => void;
  /** With `pin`, the editor stays open when another file opens. */
  onOpen: (path: string, pin: boolean) => void;
  /** When the user presses a button of a file. */
  onCommand?: (command: string, path: string) => void;
  /** What comes after the name of a file. A new function makes the list draw every row again. */
  renderEnd: (file: File, row: RowState) => ComponentChildren;
  /** What a screen reader says of it, when it is more than the status. As stable as `renderEnd`. */
  describeEnd?: ((file: File) => string) | undefined;
  t: Translate;
}

export interface RowState {
  /** How many files the buttons of the row act on: with a selected file, all those selected. */
  count: number;
  /** Whether the Tab key goes to this row and to its buttons. */
  tabIndex: number;
}

export const pathsOf = (files: readonly FileChange[]) => files.map(({ path }) => path);

/** Files that the user can go through, select and open, with the mouse or with the keyboard. */
export function FileList<File extends FileChange>({
  name,
  title,
  buttons,
  files,
  selection,
  onSelect,
  onOpen,
  onCommand,
  renderEnd,
  describeEnd,
  t,
}: FileListProps<File>) {
  const paths = pathsOf(files);
  const active = selection?.active ?? paths[0];
  const titleId = `${name}-title`;

  const go = (path: string, gesture: Gesture) => onSelect(goTo(path, gesture, paths, selection));

  const onClick = (event: MouseEvent) => {
    const { path, command } = locate(event.target);
    if (path === undefined) return;
    if (command !== undefined) {
      onCommand?.(command, path);
    } else if (event.shiftKey) {
      go(path, 'extend');
    } else if (event.ctrlKey || event.metaKey) {
      go(path, 'toggle');
    } else if (event.detail <= 1) {
      // Not the second click of a double click, which opens the file for good.
      go(path, 'only');
      onOpen(path, false);
    }
  };

  const onDblClick = ({ target }: MouseEvent) => {
    const { path, command } = locate(target);
    if (path !== undefined && command === undefined) onOpen(path, true);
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
      onSelect(selectAll(paths, path));
    } else if (command !== undefined) {
      return; // The key is for the button.
    } else if (event.key === 'Enter') {
      onOpen(path, true);
    } else if (event.key === ' ' && event.ctrlKey) {
      go(path, 'toggle');
    } else if (event.key === ' ') {
      onOpen(path, false);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <section class="files" aria-labelledby={titleId}>
      <header>
        <h2 id={titleId}>{title}</h2>
        {buttons}
      </header>
      <div
        role="grid"
        aria-labelledby={titleId}
        aria-multiselectable="true"
        data-list={name}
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
              isSelected={isSelected}
              count={isSelected && selection ? selection.paths.size : 1}
              tabIndex={file.path === active ? 0 : -1}
              renderEnd={renderEnd}
              describeEnd={describeEnd}
              t={t}
            />
          );
        })}
      </div>
    </section>
  );
}

interface FileRowProps<File> extends RowState {
  file: File;
  isSelected: boolean;
  renderEnd: (file: File, row: RowState) => ComponentChildren;
  describeEnd: ((file: File) => string) | undefined;
  t: Translate;
}

function FileRow<File extends FileChange>(props: FileRowProps<File>) {
  const { file, isSelected, count, tabIndex, renderEnd, describeEnd, t } = props;
  // Preact skips what does not change: a click changes two rows, among thousands sometimes.
  return useMemo(() => {
    const { path, from = '', status } = file;
    const name = path.slice(path.lastIndexOf('/') + 1);
    const folder = path.slice(0, -name.length - 1);
    const label = t(`status.${status}`, { from });
    // Without a name of its own, the row would be read with every button that it has.
    const spoken = [name, folder, label, describeEnd?.(file) ?? ''].filter((part) => part !== '');
    return (
      <div
        role="row"
        class="row file"
        aria-label={spoken.join(t('list.separator'))}
        aria-selected={isSelected}
        tabIndex={tabIndex}
        data-path={path}
        data-status={status}
      >
        {/* The tooltips are on the cells: on the row, they would be read after its name. */}
        <span role="gridcell" class="status" aria-label={label} title={label}>
          {letters[status]}
        </span>
        <span role="gridcell" class="path" title={`${path}\n${label}`}>
          <bdi dir="ltr" class="name">
            {name}
          </bdi>{' '}
          <bdi dir="ltr" class="folder">
            {folder}
          </bdi>
        </span>
        {renderEnd(file, { count, tabIndex })}
      </div>
    );
  }, [file, isSelected, count, tabIndex, renderEnd, describeEnd, t]);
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
export function locate(target: EventTarget | null) {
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
export function focusRow(row: HTMLElement | null | undefined, command: string | undefined): void {
  const button =
    command === undefined
      ? undefined
      : row?.querySelector<HTMLElement>(`[data-command="${command}"]`);
  (button ?? row)?.focus();
}
