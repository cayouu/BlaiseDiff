import { describe, expect, it } from 'vitest';
import { parseHostMessage, parseWebviewMessage } from '../../src/protocol.ts';

describe('parseWebviewMessage', () => {
  it('accepts a valid message', () => {
    expect(parseWebviewMessage({ type: 'ready' })).toEqual({ type: 'ready' });
  });

  it.each([
    undefined,
    null,
    'ready',
    [],
    {},
    { type: 1 },
    { type: 'unknown' },
    { type: 'constructor' },
    { type: '__proto__' },
  ])('refuses %j', (data) => {
    expect(parseWebviewMessage(data)).toBeUndefined();
  });
});

describe('parseHostMessage', () => {
  it.each([{ status: 'loading' }, { status: 'unavailable' }, { status: 'ready', count: 0 }])(
    'accepts the repositories in the state %j',
    (state) => {
      expect(parseHostMessage({ type: 'repositories', state })).toEqual({
        type: 'repositories',
        state,
      });
    },
  );

  it.each([
    undefined,
    null,
    'ready',
    { status: 'unknown' },
    { status: 'ready' },
    { status: 'ready', count: '1' },
    { status: 'ready', count: -1 },
    { status: 'ready', count: 1.5 },
    { status: 'ready', count: Number.NaN },
  ])('refuses the repositories in the state %j', (state) => {
    expect(parseHostMessage({ type: 'repositories', state })).toBeUndefined();
  });
});
