import { useCallback, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { ComparedFile } from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';
import { FileList, pathsOf } from './files.tsx';
import { follow, type Selection } from './selection.ts';

interface ComparedFilesProps {
  files: readonly ComparedFile[];
  onOpen: (path: string, pin: boolean) => void;
  onOpenAll: () => void;
  t: Translate;
}

/** The files that differ between two sides. */
export function ComparedFiles({ files, onOpen, onOpenAll, t }: ComparedFilesProps) {
  const [chosen, select] = useState<Selection>();
  // Those on the disk can change while the user reads them.
  const selection = chosen && follow(chosen, pathsOf(files));
  const renderEnd = useCallback(
    ({ lines, status }: ComparedFile) => {
      if (lines)
        return (
          <span role="gridcell">
            <Lines {...lines} t={t} />
          </span>
        );
      return status !== 'untracked' && <span role="gridcell">{t('files.binary')}</span>;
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
      renderEnd={renderEnd}
      t={t}
    />
  );
}

interface LinesProps {
  added: number;
  removed: number;
  t: Translate;
}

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
