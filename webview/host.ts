import { isHash, isOptional, isShape, isString, type Checked } from '../src/core/checks.ts';
import { parseHostMessage, type HostMessage, type WebviewMessage } from '../src/protocol.ts';
import { isComparison } from './comparison.ts';

/** Provided by VS Code. It can be called only once. */
declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: Place): void;
};

const isPlace = isShape({
  repository: isString,
  /** The selected commit. Missing when the uncommitted changes are selected. */
  selected: isOptional(isHash),
  /** What the user compares. If it is two rows, `selected` is the one that they chose first. */
  comparison: isOptional(isComparison),
  /** The commit at the top of the list. Missing when it is the uncommitted changes. */
  top: isOptional(isHash),
});
/** Where the user is in the page. */
export type Place = Checked<typeof isPlace>;

/** The link with the extension host. */
export interface Host {
  post: (message: WebviewMessage) => void;
  /** Passes each valid message to the listener. Returns a function that stops it. */
  subscribe(listener: (message: HostMessage) => void): () => void;
  /** Where the user was when VS Code discarded the page, as it does when its tab is hidden. */
  readPlace(): Place | undefined;
  keepPlace(place: Place): void;
}

export function connectToHost(): Host {
  const vscode = acquireVsCodeApi();
  return {
    post: (message) => vscode.postMessage(message),
    subscribe(listener) {
      const receive = ({ data }: MessageEvent<unknown>) => {
        const message = parseHostMessage(data);
        if (message) listener(message);
      };
      window.addEventListener('message', receive);
      return () => window.removeEventListener('message', receive);
    },
    readPlace() {
      const place = vscode.getState();
      return isPlace(place) ? place : undefined;
    },
    keepPlace: (place) => vscode.setState(place),
  };
}
