/**
 * The messages exchanged by the two halves of the extension: the extension host, which reaches Git
 * and VS Code, and the webview, which draws the tab. Each side checks what it receives.
 */

/** What is known of the Git repositories open in VS Code. */
export type RepositoriesState =
  { status: 'loading' } | { status: 'unavailable' } | { status: 'ready'; count: number };

/** From the webview to the extension host. */
export type WebviewMessage = { type: 'ready' };

/** From the extension host to the webview. */
export type HostMessage = { type: 'repositories'; state: RepositoriesState };

type Fields = Readonly<Record<string, unknown>>;

/** One check per message type: adding a type without its check does not compile. */
type Checks<Message extends { type: string }> = Readonly<
  Record<Message['type'], (fields: Fields) => boolean>
>;

const webviewMessageChecks: Checks<WebviewMessage> = {
  ready: () => true,
};

const hostMessageChecks: Checks<HostMessage> = {
  repositories: ({ state }) => isRepositoriesState(state),
};

/** Returns the message if it is valid, `undefined` otherwise. */
export function parseWebviewMessage(data: unknown): WebviewMessage | undefined {
  return parse<WebviewMessage>(data, webviewMessageChecks);
}

/** Returns the message if it is valid, `undefined` otherwise. */
export function parseHostMessage(data: unknown): HostMessage | undefined {
  return parse<HostMessage>(data, hostMessageChecks);
}

function parse<Message extends { type: string }>(
  data: unknown,
  checks: Checks<Message>,
): Message | undefined {
  if (!isFields(data)) return undefined;
  const type = data['type'];
  if (typeof type !== 'string' || !Object.hasOwn(checks, type)) return undefined;
  return checks[type as Message['type']](data) ? (data as unknown as Message) : undefined;
}

function isRepositoriesState(value: unknown): value is RepositoriesState {
  if (!isFields(value)) return false;
  switch (value['status']) {
    case 'loading':
    case 'unavailable':
      return true;
    case 'ready':
      return Number.isSafeInteger(value['count']) && Number(value['count']) >= 0;
    default:
      return false;
  }
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}
