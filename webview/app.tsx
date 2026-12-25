import { useEffect, useReducer } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { Action, Draft, HostMessage, Problem, Repositories } from '../src/protocol.ts';
import { OperationBanner, ProblemBanner } from './banners.tsx';
import { Changes } from './changes.tsx';
import { CommitForm } from './commitForm.tsx';
import type { Host } from './host.ts';
import { Toolbar } from './toolbar.tsx';

interface AppProps {
  host: Host;
  t: Translate;
}

/** The last message of each type. */
interface State {
  repositories: Repositories;
  draft: { repository: string; draft: Draft };
  action: Action | undefined;
  problem: Problem | undefined;
}

const noDraft: Draft = { text: '', amend: false };

const initialState: State = {
  repositories: { status: 'loading' },
  draft: { repository: '', draft: noDraft },
  action: undefined,
  problem: undefined,
};

function receive(state: State, message: HostMessage): State {
  switch (message.type) {
    case 'repositories':
      return { ...state, repositories: message.repositories };
    case 'draft':
      return { ...state, draft: message };
    case 'activity':
      return { ...state, action: message.action };
    case 'problem':
      return { ...state, problem: message.problem };
  }
}

export function App({ host, t }: AppProps) {
  const [{ repositories, draft, action, problem }, dispatch] = useReducer(receive, initialState);

  useEffect(() => {
    const unsubscribe = host.subscribe(dispatch);
    host.post({ type: 'ready' });
    return unsubscribe;
  }, [host]);

  if (repositories.status !== 'ready') {
    return <Placeholder text={t(`repositories.${repositories.status}`)} />;
  }
  const { all, shown } = repositories;
  if (!shown) return <Placeholder text={t('repositories.none')} />;

  const { post } = host;
  return (
    <>
      <Toolbar all={all} repository={shown} isBusy={action !== undefined} post={post} t={t} />
      {action !== undefined && (
        <div class="progress" role="progressbar" aria-label={t(`activity.${action}`)} />
      )}
      {problem?.repository === shown.id && <ProblemBanner problem={problem} post={post} t={t} />}
      {shown.operation && <OperationBanner operation={shown.operation} post={post} t={t} />}
      <CommitForm
        key={`commit ${shown.id}`}
        repository={shown}
        draft={draft.repository === shown.id ? draft.draft : noDraft}
        action={action}
        post={post}
        t={t}
      />
      <Changes key={`changes ${shown.id}`} repository={shown} post={post} t={t} />
    </>
  );
}

function Placeholder({ text }: { text: string }) {
  return (
    <main class="placeholder">
      <p role="status">{text}</p>
    </main>
  );
}
