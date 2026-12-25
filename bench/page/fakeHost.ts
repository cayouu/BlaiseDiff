/** Stands in for VS Code: applies the settings of the bench, then answers with simulated data. */
import { parseWebviewMessage, type HostMessage, type Search } from '../../src/protocol.ts';
import { simulate, usual, type Story } from './commits.ts';
import { comparisons, scenarios, searches, selections, settings, stories } from './scenarios.ts';

const address = new URLSearchParams(location.search);
const setting = (name: keyof typeof settings) => address.get(name) ?? settings[name][0] ?? '';

document.documentElement.lang = setting('locale');
document.documentElement.dir = setting('direction');
document.documentElement.dataset['theme'] = setting('theme');

const messages: Record<string, HostMessage[]> = scenarios;
const selected: Record<string, string | undefined> = selections;

const compared: Record<string, unknown> = comparisons;
const told: Record<string, Story | undefined> = stories;
const sought: Record<string, Search | undefined> = searches;
const answer = simulate(told[setting('scenario')] ?? usual, sought[setting('scenario')]);

/** What VS Code keeps for the page. */
let state: unknown = {
  repository: 'shop',
  selected: selected[setting('scenario')],
  comparison: compared[setting('scenario')],
};

/** About as long as Git takes to read a commit, in milliseconds. */
const DELAY = 80;

function acquireVsCodeApi() {
  return {
    postMessage(data: unknown) {
      const message = parseWebviewMessage(data);
      if (!message) throw new Error(`Invalid message from the tab: ${JSON.stringify(data)}`);
      const replies = message.type === 'ready' ? messages[setting('scenario')] : answer(message);
      if (!replies?.length) console.log('The tab asks:', message);
      setTimeout(() => {
        for (const each of replies ?? []) window.postMessage(each, location.origin);
      }, DELAY);
    },
    getState: () => state,
    setState(next: unknown) {
      state = next;
    },
  };
}

Object.assign(window, { acquireVsCodeApi });
