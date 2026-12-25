// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';

it('starts, and only keeps from VS Code the shortcut that it would obey a second time', async () => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  const postMessage = vi.fn();
  vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage, getState: () => 'something else' }));

  await import('../../webview/main.tsx');
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'ready' }));
  expect(root.textContent).toBe('Looking for Git repositories…');

  const heard: string[] = [];
  window.addEventListener('keydown', ({ key }) => heard.push(key));
  for (const key of ['a', 'A', 's']) {
    const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true });
    root.firstElementChild?.dispatchEvent(event);
  }
  expect(heard).toEqual(['s']);
});
