import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { Problem, Repository, WebviewMessage } from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';

interface BannerProps {
  post: (message: WebviewMessage) => void;
  t: Translate;
}

/** Why the last action failed. */
export function ProblemBanner({ problem, post, t }: BannerProps & { problem: Problem }) {
  const { action, reason, details } = problem;
  return (
    <div class="banner error" role="alert">
      <Icon name="error" />
      <div class="text">
        <strong>{t(`failure.${action}`)}</strong> {reason && t(`problem.${reason}`)}
        {details !== '' && (
          <details open={reason === undefined}>
            <summary>{t('problem.details')}</summary>
            <pre dir="ltr">{details}</pre>
          </details>
        )}
      </div>
      <Button
        class="icon"
        title={t('problem.close')}
        label={t('problem.close')}
        onPress={() => post({ type: 'closeProblem' })}
      >
        <Icon name="close" />
      </Button>
    </div>
  );
}

interface OperationBannerProps extends BannerProps {
  repository: Repository;
  /** Whether an action is running. */
  isBusy: boolean;
}

/** What Git started and that the user has to finish, or the conflicts that a stash left. */
export function OperationBanner({ repository, isBusy, post, t }: OperationBannerProps) {
  const { id, groups, operation, progress } = repository;
  const banner = useRef<HTMLDivElement>(null);
  useFocusReturn(banner);

  const isUnresolved = groups.conflicts.length > 0;
  // Without another commit to go on with, to skip this one is to abort.
  const canSkip = progress?.commit && (operation === 'rebase' || progress.left > 0);
  return (
    <div class="banner warning" ref={banner}>
      <Icon name="warning" />
      <div class="text" role="status">
        {t(`operation.${operation ?? 'stash'}`)}
        {progress?.commit && (
          <div>
            <code>{progress.commit.hash.slice(0, 7)}</code> <bdi>{progress.commit.subject}</bdi>
          </div>
        )}
        {progress && progress.left > 0 && (
          <div>{t('operation.left', { count: progress.left })}</div>
        )}
      </div>
      <div class="buttons">
        {isUnresolved && (
          <Button
            class="secondary"
            title={t('claude.title')}
            disabled={isBusy}
            onPress={() => post({ type: 'resolveWithClaude', repository: id })}
          >
            <Icon name="sparkle" /> {t('claude.name')}
          </Button>
        )}
        {/* The commit of the user ends a merge. */}
        {operation !== undefined && operation !== 'merge' && (
          <Button
            class="primary"
            disabled={isBusy || isUnresolved}
            reason={isUnresolved ? t('resume.conflicts') : undefined}
            onPress={() => post({ type: 'resume', repository: id })}
          >
            {t('resume.name')}
          </Button>
        )}
        {canSkip && (
          <Button
            class="secondary"
            disabled={isBusy}
            onPress={() => post({ type: 'skip', repository: id })}
          >
            {t('skip.name')}
          </Button>
        )}
        {operation !== undefined && (
          <Button
            class="secondary"
            disabled={isBusy}
            onPress={() => post({ type: 'abort', repository: id })}
          >
            {t('abort.name')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The button that the user pressed goes away with the banner: the focus goes to the commits. */
function useFocusReturn(banner: { readonly current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const element = banner.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      document.querySelector<HTMLElement>('[role="listbox"]')?.focus();
    };
  }, [banner]);
}
