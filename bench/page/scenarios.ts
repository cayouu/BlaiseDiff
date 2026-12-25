import { dictionaries } from '../../src/core/i18n.ts';
import type { HostMessage } from '../../src/protocol.ts';

/** What the simulated extension host answers when the tab is ready. */
export const scenarios = {
  'one repository': [{ type: 'repositories', state: { status: 'ready', count: 1 } }],
  'many repositories': [{ type: 'repositories', state: { status: 'ready', count: 1234 } }],
  'no repository': [{ type: 'repositories', state: { status: 'ready', count: 0 } }],
  'still looking': [],
  'Git unavailable': [{ type: 'repositories', state: { status: 'unavailable' } }],
} satisfies Record<string, HostMessage[]>;

/** The settings of the bench, in the order of its lists. The first value is the default one. */
export const settings = {
  scenario: Object.keys(scenarios),
  locale: Object.keys(dictionaries),
  theme: ['dark', 'light', 'high-contrast', 'high-contrast-light'],
  direction: ['ltr', 'rtl'],
};
