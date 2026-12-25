/** Stands in for VS Code: applies the settings of the bench, then answers with simulated data. */
import { parseWebviewMessage, type HostMessage } from '../../src/protocol.ts';
import { scenarios, settings } from './scenarios.ts';

const address = new URLSearchParams(location.search);
const setting = (name: keyof typeof settings) => address.get(name) ?? settings[name][0] ?? '';

document.documentElement.lang = setting('locale');
document.documentElement.dir = setting('direction');
document.documentElement.dataset['theme'] = setting('theme');

const answers: Record<string, HostMessage[]> = scenarios;

function acquireVsCodeApi() {
  return {
    postMessage(data: unknown) {
      const message = parseWebviewMessage(data);
      if (!message) throw new Error(`Invalid message from the tab: ${JSON.stringify(data)}`);
      if (message.type !== 'ready') {
        console.log('The tab asks:', message);
        return;
      }
      for (const answer of answers[setting('scenario')] ?? []) {
        window.postMessage(answer, location.origin);
      }
    },
  };
}

Object.assign(window, { acquireVsCodeApi });
