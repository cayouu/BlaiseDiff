import { useEffect, useMemo, useReducer } from 'preact/hooks';
import { createTranslator, type Locale } from '../src/core/i18n.ts';
import { OperationBanner, ProblemBanner } from './banners.tsx';
import { Changes } from './changes.tsx';
import { CommitForm } from './commitForm.tsx';
import { createDates } from './dates.ts';
import type { Host } from './host.ts';
import { Panes } from './panes.tsx';
import { initialState, receive } from './state.ts';
import { Toolbar } from './toolbar.tsx';

interface AppProps {
  host: Host;
  locale: Locale;
}

export function App({ host, locale }: AppProps) {
  const [state, dispatch] = useReducer(receive, initialState);
  const { repositories, draft, action, problem } = state;
  const t = useMemo(() => createTranslator(locale), [locale]);
  const dates = useMemo(() => createDates(locale), [locale]);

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
      <Panes key={shown.id} repository={shown} state={state} host={host} t={t} dates={dates}>
        <CommitForm
          repository={shown}
          draft={draft.repository === shown.id ? draft.draft : initialState.draft.draft}
          action={action}
          post={post}
          t={t}
        />
        <Changes repository={shown} post={post} t={t} />
      </Panes>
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
