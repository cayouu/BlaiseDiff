import { extendGraph, scatter, startGraph, type Graph } from '../src/core/graph.ts';
import type { Action, HostMessage, Problem, Repositories, Settings } from '../src/protocol.ts';

/** What a message says, without its type. */
type Content<Type extends HostMessage['type']> = Omit<Extract<HostMessage, { type: Type }>, 'type'>;

/** What the extension sent. */
export interface State {
  repositories: Repositories;
  settings: Settings;
  draft: Content<'draft'>;
  action: Action | undefined;
  problem: Problem | undefined;
  /** All the commits received so far, and where the graph draws them. */
  history: (Omit<Content<'history'>, 'from' | 'head'> & { graph: Graph }) | undefined;
  /** The repository whose history Git reads again, for other commits than those of `history`. */
  reading: Content<'reading'> | undefined;
  /** Why there is no other commit. */
  historyFailure: Content<'unreadable'> | undefined;
  branches: Content<'branches'> | undefined;
  stashes: Content<'stashes'> | undefined;
  /** The last fork that the extension looked for. */
  fork: Content<'fork'> | undefined;
  /** The last commit that the extension read. */
  details: Content<'details'> | undefined;
  /** The last commits that the extension compared. */
  files: Content<'files'> | undefined;
  /** The last commit that the extension could not read. */
  commitFailure: Content<'unreadable'> | undefined;
  /** The last commit that the user asked to see from elsewhere in VS Code. */
  revealed: Content<'reveal'> | undefined;
}

export const initialState: State = {
  repositories: { status: 'loading' },
  settings: { details: 'beside' },
  draft: { repository: '', draft: { text: '', amend: false } },
  action: undefined,
  problem: undefined,
  history: undefined,
  reading: undefined,
  historyFailure: undefined,
  branches: undefined,
  stashes: undefined,
  fork: undefined,
  details: undefined,
  files: undefined,
  commitFailure: undefined,
  revealed: undefined,
};

export function receive(state: State, message: HostMessage): State {
  switch (message.type) {
    case 'repositories':
      return { ...state, repositories: message.repositories };
    case 'settings':
      return { ...state, settings: message.settings };
    case 'reading':
      return { ...state, reading: message };
    case 'draft':
      return { ...state, draft: message };
    case 'activity':
      return { ...state, action: message.action };
    case 'problem':
      return { ...state, problem: message.problem };
    case 'history': {
      const { repository, from, commits, isComplete, head, search } = message;
      const known = from > 0 ? about(repository, state.history) : undefined;
      // These commits follow others that are no longer there.
      if (from !== (known?.commits.length ?? 0)) return state;
      const all = known ? [...known.commits, ...commits] : commits;
      const history = {
        repository,
        commits: all,
        isComplete,
        search,
        graph: search
          ? scatter(all.length)
          : // The graph goes on from where the previous commits left it.
            extendGraph(known?.graph ?? startGraph(head), commits),
      };
      const reading = from === 0 ? undefined : state.reading;
      return { ...state, history, reading, historyFailure: undefined };
    }
    case 'branches':
      return { ...state, branches: message };
    case 'stashes':
      return { ...state, stashes: message };
    case 'fork':
      return { ...state, fork: message };
    case 'details':
      return { ...state, details: message };
    case 'files':
      return { ...state, files: message };
    case 'unreadable':
      return message.commit === undefined
        ? { ...state, reading: undefined, historyFailure: message }
        : { ...state, commitFailure: message };
    case 'reveal':
      return { ...state, revealed: message };
  }
}

/** The content of a message, if it is about this repository. */
export function about<Received extends { repository: string }>(
  repository: string,
  received: Received | undefined,
): Received | undefined {
  return received?.repository === repository ? received : undefined;
}
