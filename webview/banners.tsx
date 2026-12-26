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
  repository: string;
  operation: NonNullable<Repository['operation']>;
  /** Whether an action is running. */
  isBusy: boolean;
}

/** What Git started and that the user has to finish. */
export function OperationBanner(props: OperationBannerProps) {
  const { repository, operation, isBusy, post, t } = props;
  return (
    <div class="banner warning" role="status">
      <Icon name="warning" />
      <div class="text">{t(`operation.${operation}`)}</div>
      {operation === 'merge' && (
        <Button
          class="secondary"
          disabled={isBusy}
          onPress={() => post({ type: 'abort', repository })}
        >
          {t('abort.name')}
        </Button>
      )}
      {operation === 'rebase' && (
        <Button class="secondary" onPress={() => post({ type: 'openSourceControl' })}>
          {t('operation.openSourceControl')}
        </Button>
      )}
    </div>
  );
}
