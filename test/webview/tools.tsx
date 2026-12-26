/** Opens the page of the tab in a simulated browser, and acts on it like a user. */
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { shop } from '../../bench/page/scenarios.ts';
import type { HostMessage, Repository, WebviewMessage } from '../../src/protocol.ts';
import { App } from '../../webview/app.tsx';
import type { Place } from '../../webview/host.ts';

/** Opens the page, which receives these messages. `kept` is where the user was the last time. */
export function open(messages: readonly HostMessage[], kept?: Place) {
  const asked: WebviewMessage[] = [];
  let place = kept;
  let listener: (message: HostMessage) => void = () => undefined;
  const host = {
    post: (message: WebviewMessage) => void asked.push(message),
    subscribe(newListener: typeof listener) {
      listener = newListener;
      return () => undefined;
    },
    readPlace: () => place,
    keepPlace: (next: Place) => void (place = next),
  };
  const root = document.createElement('div');
  document.body.replaceChildren(root);

  const receive = (...received: readonly HostMessage[]) =>
    act(() => {
      for (const message of received) listener(message);
    });
  void act(() => render(<App host={host} locale="en" />, root));
  void receive(...messages);

  return {
    root,
    receive,
    /** What the page asked since the last call. */
    takeAsked: () => asked.splice(0),
    getPlace: () => place,
  };
}

/** The state of the repository when it differs from `shop` by these properties. */
export const state = (differences: Partial<Repository>): HostMessage => ({
  type: 'repositories',
  repositories: {
    status: 'ready',
    all: [{ id: 'shop', name: 'shop' }],
    shown: { ...shop, ...differences },
  },
});

export function find(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Nothing matches ${selector}.`);
  return element;
}

export const textsOf = (selector: string) =>
  [...document.querySelectorAll(selector)].map(({ textContent }) => textContent.trim());

/** What a screen reader says of each file, in the part of the page that this selector matches. */
export const rowNames = (within: string) =>
  [...document.querySelectorAll(`${within} [role="row"]`)].map((row) =>
    row.getAttribute('aria-label'),
  );

/** What a screen reader says of each icon that stands for a word, there. */
export const iconNames = (within: string) =>
  [...document.querySelectorAll(`${within} .codicon[role="img"]`)].map((icon) =>
    icon.getAttribute('aria-label'),
  );

export const messageBox = () => find('textarea') as HTMLTextAreaElement;

export function button(name: string): HTMLElement {
  const all = [...document.querySelectorAll('button')];
  const found = all.find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent).trim() === name,
  );
  if (!found) throw new Error(`No button is named "${name}".`);
  return found;
}

export const click = (element: HTMLElement, keys: MouseEventInit = {}) =>
  act(() => void element.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys })));

/** Asks for the menu of an element, with the mouse or with the Menu key when it has the focus. */
export const rightClick = (element: HTMLElement, place: MouseEventInit = {}) =>
  act(() => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...place });
    element.dispatchEvent(event);
  });

export const isMenuOpen = () => document.querySelector('[role="menu"]') !== null;

/** What the open menu offers. */
export const menuItems = () => textsOf('[role="menuitem"]').map((name) => name.trim());

/** The first item of the open menu that has this name. */
export function menuItem(name: string): HTMLElement {
  const all = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const found = all.find(({ textContent }) => textContent.trim() === name);
  if (!found) throw new Error(`The menu has no "${name}": ${menuItems().join(', ')}.`);
  return found;
}

/** What a screen reader says after the name of what the user cannot press. */
export const reasonOf = (element: HTMLElement) => element.getAttribute('aria-description');

export const doubleClick = (element: HTMLElement) =>
  act(() => void element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));

/** Presses a key where the focus is. */
export const press = (key: string, keys: KeyboardEventInit = {}) =>
  act(() => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...keys });
    document.activeElement?.dispatchEvent(event);
  });

export function type(text: string): void {
  messageBox().value = text;
  void act(() => void messageBox().dispatchEvent(new InputEvent('input', { bubbles: true })));
}

export function choose(list: HTMLElement, value: string): void {
  (list as HTMLSelectElement).value = value;
  void act(() => void list.dispatchEvent(new Event('change', { bubbles: true })));
}
