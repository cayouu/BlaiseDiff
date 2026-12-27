import { useCallback, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { ComparedFile } from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';
import { FileList, pathsOf, type RowState } from './files.tsx';
import { follow, goTo, type Selection } from './selection.ts';

interface ComparedFilesProps {
  files: readonly ComparedFile[];
  /** The file where the user starts, if the list has it. Otherwise, the first one. */
  first?: string | undefined;
  /** When the user asks for the commits that changed a file. */
  onHistory: (path: string) => void;
  onOpen: (path: string, pin: boolean) => void;
  onOpenAll: () => void;
  t: Translate;
}

/** The files that differ between two sides. */
export function ComparedFiles(props: ComparedFilesProps) {
  const { files, first, onHistory, onOpen, onOpenAll, t } = props;
  const [chosen, select] = useState<Selection | undefined>(() => {
    const paths = pathsOf(files);
    return first !== undefined && paths.includes(first)
      ? goTo(first, 'only', paths, undefined)
      : undefined;
  });
  // Those on the disk can change while the user reads them.
  const selection = chosen && follow(chosen, pathsOf(files));
  const renderEnd = useCallback(
    ({ lines, status }: ComparedFile, { tabIndex }: RowState) => {
      // Git knows nothing of a file that it does not track.
      if (status === 'untracked') return false;
      const history = t('fileHistory.title');
      return (
        <>
          <span role="gridcell" class="actions">
            <button
              type="button"
              class="icon"
              title={history}
              aria-label={history}
              tabIndex={tabIndex}
              data-command="history"
            >
              <Icon name="history" />
            </button>
          </span>
          <span role="gridcell">{lines ? <Lines {...lines} t={t} /> : t('files.binary')}</span>
        </>
      );
    },
    [t],
  );
  const describeEnd = useCallback(
    ({ lines, status }: ComparedFile) => {
      if (status === 'untracked') return '';
      return lines ? sayLines(lines, t).join(t('list.separator')) : t('files.binary');
    },
    [t],
  );
  if (files.length === 0) return <p>{t('files.none')}</p>;

  const total = { added: 0, removed: 0 };
  for (const { lines } of files) {
    total.added += lines?.added ?? 0;
    total.removed += lines?.removed ?? 0;
  }
  const openAll = t('openAll.name');

  return (
    <FileList
      name="compared"
      title={t('files.title', { count: files.length })}
      buttons={
        <>
          <Lines {...total} t={t} />
          <Button class="icon" title={openAll} label={openAll} onPress={onOpenAll}>
            <Icon name="diff-multiple" />
          </Button>
        </>
      }
      files={files}
      selection={selection}
      onSelect={select}
      onOpen={onOpen}
      onCommand={(_, path) => onHistory(path)}
      renderEnd={renderEnd}
      describeEnd={describeEnd}
      t={t}
    />
  );
}

interface LinesProps {
  added: number;
  removed: number;
  t: Translate;
}

/** How many lines changed, in words. */
const sayLines = ({ added, removed }: Omit<LinesProps, 't'>, t: Translate) => [
  ...(added > 0 ? [t('files.added', { count: added })] : []),
  ...(removed > 0 ? [t('files.removed', { count: removed })] : []),
];

/** How many lines changed. */
function Lines({ added, removed, t }: LinesProps) {
  return (
    <span class="lines" dir="ltr">
      {added > 0 && (
        <span class="added" title={t('files.added', { count: added })}>
          +{added}
        </span>
      )}
      {removed > 0 && (
        <span class="removed" title={t('files.removed', { count: removed })}>
          −{removed}
        </span>
      )}
    </span>
  );
}

/** What stands for the files until they come. `failure` is what Git said if it could not read. */
export function Waiting({ failure, t }: { failure: string | undefined; t: Translate }) {
  if (failure === undefined) {
    return (
      <p role="status" class="late">
        {t('details.loading')}
      </p>
    );
  }
  return (
    <div role="alert">
      <p>{t('details.unreadable')}</p>
      <pre dir="ltr">{failure}</pre>
    </div>
  );
}
