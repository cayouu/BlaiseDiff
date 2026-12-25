import { useEffect, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { RepositoriesState } from '../src/protocol.ts';
import type { Host } from './host.ts';

interface AppProps {
  host: Host;
  t: Translate;
}

export function App({ host, t }: AppProps) {
  const [repositories, setRepositories] = useState<RepositoriesState>({ status: 'loading' });

  useEffect(() => {
    const unsubscribe = host.subscribe((message) => setRepositories(message.state));
    host.post({ type: 'ready' });
    return unsubscribe;
  }, [host]);

  return (
    <>
      <header class="toolbar">
        <span class="codicon codicon-git-commit" aria-hidden="true" />
        <h1>BlaiseDiff</h1>
      </header>
      <main class="placeholder">
        <p role="status">{describeRepositories(repositories, t)}</p>
      </main>
    </>
  );
}

function describeRepositories(repositories: RepositoriesState, t: Translate): string {
  switch (repositories.status) {
    case 'loading':
      return t('repositories.loading');
    case 'unavailable':
      return t('repositories.unavailable');
    case 'ready':
      return repositories.count === 0
        ? t('repositories.none')
        : t('repositories.count', { count: repositories.count });
  }
}
