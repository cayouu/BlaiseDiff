import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { ComparedFile, Repository, Stash, WebviewMessage } from '../src/protocol.ts';
import { ComparedFiles, Waiting } from './comparedFiles.tsx';
import { Button, Icon } from './controls.tsx';
import type { Dates } from './dates.ts';
import { Fact, shorten } from './details.tsx';
import { Labels } from './labels.tsx';

const nameOf = ({ index }: Stash) => `stash@{${index}}`;

/** What the user can do to a stash. */
const commands = [
  { type: 'applyStash', icon: 'git-stash-apply' },
  { type: 'popStash', icon: 'git-stash-pop' },
  { type: 'dropStash', icon: 'trash' },
] as const;

interface StashProps {
  repository: Repository;
  /** Whether an action is running. */
  isBusy: boolean;
  post: (message: WebviewMessage) => void;
  t: Translate;
  dates: Dates;
}

/** What each button of a stash is called, and whether the user can press it now, or why not. */
export function describeCommands(repository: Repository, isBusy: boolean, t: Translate) {
  // Git brings nothing back while there are conflicts.
  const isInConflict = repository.groups.conflicts.length > 0;
  return commands.map(({ type, icon }) => {
    const isBlocked = isInConflict && type !== 'dropStash';
    return {
      type,
      icon,
      name: t(`${type}.name`),
      title: t(`${type}.title`),
      disabled: isBusy || isBlocked,
      reason: isBlocked ? t('stash.conflicts') : undefined,
    };
  });
}

interface StashListProps extends StashProps {
  stashes: readonly Stash[];
  onSelect: (stash: string) => void;
  /** When the last stash goes, and the focus with it. */
  onLeave: () => void;
}

/** What the user put aside, the last one first. */
export function StashList(props: StashListProps) {
  const { repository, stashes, onSelect, onLeave, post, t, dates } = props;
  const list = useRef<HTMLUListElement>(null);
  const rememberFocus = useFocusRescue(list, stashes, onLeave);
  if (stashes.length === 0) return null;
  const all = describeCommands(repository, props.isBusy, t);
  return (
    <section class="stashes" aria-labelledby="stashes">
      <h2 id="stashes">{t('stashes.title', { count: stashes.length })}</h2>
      <ul ref={list} onFocusIn={rememberFocus}>
        {stashes.map((stash) => (
          <li key={stash.hash}>
            <Button class="stash" title={stash.message} onPress={() => onSelect(stash.hash)}>
              <bdi class="subject">{stash.message}</bdi>
              <span class="date" title={dates.full(stash.date)}>
                {dates.short(stash.date)}
              </span>
              <code dir="ltr">{nameOf(stash)}</code>
            </Button>
            {all.map(({ type, icon, title, disabled, reason }) => (
              <Button
                key={type}
                class="icon"
                title={title}
                // Several stashes have the same buttons.
                label={`${title} (${nameOf(stash)})`}
                disabled={disabled}
                reason={reason}
                onPress={() => post({ type, repository: repository.id, stash: stash.hash })}
              >
                <Icon name={icon} />
              </Button>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * When the stash that has the focus goes, gives the focus to the one that takes its place. Returns
 * what to do each time that an element gets the focus.
 */
function useFocusRescue(
  list: { readonly current: HTMLElement | null },
  stashes: readonly Stash[],
  onLeave: () => void,
): (event: FocusEvent) => void {
  const last = useRef<{ element: Element; row: number; button: number }>(undefined);

  useLayoutEffect(() => {
    const isLost = last.current?.element.isConnected === false;
    if (!last.current || !isLost) return;
    if (document.activeElement !== document.body || !document.hasFocus()) return;
    const { row, button } = last.current;
    last.current = undefined;
    const rows = list.current?.children;
    const next = rows?.[Math.min(row, rows.length - 1)]?.children[button];
    if (next instanceof HTMLElement) next.focus();
    else onLeave();
  }, [stashes]);

  return ({ target }) => {
    const button = target instanceof Element ? target.closest('button') : null;
    const row = button?.parentElement;
    if (!button || !row) return;
    const findIndex = (element: Element) =>
      [...(element.parentElement?.children ?? [])].indexOf(element);
    last.current = { element: button, row: findIndex(row), button: findIndex(button) };
  };
}

interface StashDetailsProps extends StashProps {
  stash: Stash;
  /** The last one that the extension made, maybe of other commits. */
  comparison: { before: string | undefined; after: string; files: ComparedFile[] } | undefined;
  /** What Git said if it could not read the stash. */
  failure: string | undefined;
  /** When the user asks for the commits that changed a file. */
  onHistory: (path: string) => void;
  /** When the user follows the link to the commit that the changes were on. */
  onGoTo: (commit: string) => void;
}

/** What the user put aside in a stash. */
export function StashDetails(props: StashDetailsProps) {
  const { stash, comparison, failure, onHistory, onGoTo, post, t, dates } = props;
  const { hash, base, message, branch, date } = stash;
  const repository = props.repository.id;
  const compared = { repository, before: base, after: hash };
  useEffect(() => {
    post({ type: 'compare', repository, before: base, after: hash });
  }, [post, repository, base, hash]);

  const name = nameOf(stash);
  const copy = t('copy.title');
  return (
    <article class="details">
      <h1 dir="auto">{message}</h1>
      <Labels labels={[{ kind: 'stash', name }]} t={t} />
      <dl>
        <Fact name={t('stash.date')}>{dates.full(date)}</Fact>
        {branch !== undefined && (
          <Fact name={t('stash.branch')}>
            <bdi dir="ltr">{branch}</bdi>
          </Fact>
        )}
        <Fact name={t('stash.base')}>
          <Button class="link" title={t('details.goToParent')} onPress={() => onGoTo(base)}>
            <code dir="ltr">{shorten(base)}</code>
          </Button>
        </Fact>
        <Fact name={t('label.stash')}>
          <code dir="ltr">{hash}</code>
          <Button
            class="icon"
            title={copy}
            label={copy}
            onPress={() => post({ type: 'copy', repository, commit: hash })}
          >
            <Icon name="copy" />
          </Button>
        </Fact>
      </dl>
      <div class="buttons">
        {describeCommands(props.repository, props.isBusy, t).map(
          ({ type, icon, name: text, title, disabled, reason }) => (
            <Button
              key={type}
              class="secondary"
              title={title}
              disabled={disabled}
              reason={reason}
              onPress={() => post({ type, repository, stash: hash })}
            >
              <Icon name={icon} /> {text}
            </Button>
          ),
        )}
      </div>
      {comparison?.after === hash && comparison.before === base ? (
        <ComparedFiles
          files={comparison.files}
          after={hash}
          names={{ before: shorten(base), after: name }}
          onHistory={onHistory}
          onRestore={(path, source) =>
            post({ type: 'restoreFile', ...compared, path, name: source })
          }
          onOpen={(path, pin) =>
            post({
              type: 'openDiff',
              ...compared,
              path,
              names: { before: undefined, after: name },
              pin,
            })
          }
          onOpenAll={() => post({ type: 'openAll', ...compared, title: `${name} ${message}` })}
          t={t}
        />
      ) : (
        <Waiting failure={failure} t={t} />
      )}
    </article>
  );
}
