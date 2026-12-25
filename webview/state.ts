import type { Action, HostMessage, Problem, Repositories } from '../src/protocol.ts';

/** What a message says, without its type. */
type Content<Type extends HostMessage['type']> = Omit<Extract<HostMessage, { type: Type }>, 'type'>;

/** What the extension sent. */
export interface State {
  repositories: Repositories;
  draft: Content<'draft'>;
  action: Action | undefined;
  problem: Problem | undefined;
  /** All the commits received so far. */
  history: Omit<Content<'history'>, 'from'> | undefined;
  /** Why there is no other commit. */
  historyFailure: Content<'unreadable'> | undefined;
  branches: Content<'branches'> | undefined;
  /** The last fork that the extension looked for. */
  fork: Content<'fork'> | undefined;
  /** The last commit that the extension read. */
  details: Content<'details'> | undefined;
  /** The last commits that the extension compared. */
  files: Content<'files'> | undefined;
  /** The last commit that the extension could not read. */
  commitFailure: Content<'unreadable'> | undefined;
}

export const initialState: State = {
  repositories: { status: 'loading' },
  draft: { repository: '', draft: { text: '', amend: false } },
  action: undefined,
  problem: undefined,
  history: undefined,
  historyFailure: undefined,
  branches: undefined,
  fork: undefined,
  details: undefined,
  files: undefined,
  commitFailure: undefined,
};

export function receive(state: State, message: HostMessage): State {
  switch (message.type) {
    case 'repositories':
      return { ...state, repositories: message.repositories };
    case 'draft':
      return { ...state, draft: message };
    case 'activity':
      return { ...state, action: message.action };
    case 'problem':
      return { ...state, problem: message.problem };
    case 'history': {
      const { repository, from, commits, isComplete } = message;
      const known = about(repository, state.history)?.commits ?? [];
      // These commits follow others that are no longer there.
      if (from > 0 && from !== known.length) return state;
      const history = {
        repository,
        commits: from > 0 ? [...known, ...commits] : commits,
        isComplete,
      };
      return { ...state, history, historyFailure: undefined };
    }
    case 'branches':
      return { ...state, branches: message };
    case 'fork':
      return { ...state, fork: message };
    case 'details':
      return { ...state, details: message };
    case 'files':
      return { ...state, files: message };
    case 'unreadable':
      return message.commit === undefined
        ? { ...state, historyFailure: message }
        : { ...state, commitFailure: message };
  }
}

/** The content of a message, if it is about this repository. */
export function about<Received extends { repository: string }>(
  repository: string,
  received: Received | undefined,
): Received | undefined {
  return received?.repository === repository ? received : undefined;
}
