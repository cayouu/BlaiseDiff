import { parseHostMessage, type HostMessage, type WebviewMessage } from '../src/protocol.ts';

/** Provided by VS Code. It can be called only once. */
declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };

/** The link with the extension host. */
export interface Host {
  post: (message: WebviewMessage) => void;
  /** Passes each valid message to the listener. Returns a function that stops it. */
  subscribe(listener: (message: HostMessage) => void): () => void;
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
  };
}
