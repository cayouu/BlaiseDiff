import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './controls.tsx';

/** Where something is in the window, in pixels from its top left corner. */
export interface Point {
  x: number;
  y: number;
}

export interface MenuItem {
  name: string;
  icon: string;
  disabled?: boolean;
  /** Why it is disabled, when the page does not say it. */
  reason?: string | undefined;
  onPress: () => void;
}

export interface MenuSection {
  /** What its items are about, when it is not what the whole menu is about. */
  heading?: { icon: string; kind: string; name: string };
  items: readonly MenuItem[];
}

interface MenuProps {
  /** What a screen reader calls it. */
  name: string;
  at: Point;
  sections: readonly MenuSection[];
  onClose: () => void;
}

/** What the user can do, in a list next to the pointer. It has the focus until it closes. */
export function Menu({ name, at, sections, onClose }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (menu.current) place(menu.current, at);
  }, [at]);
  useFocus(menu, at);
  useDismissal(menu, onClose);

  const onKeyDown = (event: KeyboardEvent) => {
    const items = itemsOf(menu.current);
    const current = items.findIndex((item) => item === document.activeElement);
    const { length } = items;
    const targets = new Map([
      ['ArrowDown', (current + 1) % length],
      ['ArrowUp', (current - 1 + length) % length],
      ['Home', 0],
      ['End', length - 1],
    ]);
    const target = targets.get(event.key) ?? findByLetter(items, current, event);
    if (target !== undefined) items[target]?.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') onClose();
    // The button that has the focus acts by itself.
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      role="menu"
      class="menu"
      aria-label={name}
      ref={menu}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {sections.map(({ heading, items }, section) => (
        <div
          key={section}
          role="group"
          aria-labelledby={heading ? `${id}-${section}` : undefined}
          class="section"
        >
          {heading && (
            <div id={`${id}-${section}`} class="heading" role="presentation">
              <Icon name={heading.icon} label={heading.kind} /> <bdi dir="ltr">{heading.name}</bdi>
            </div>
          )}
          {items.map(({ name: text, icon, disabled = false, reason, onPress }) => (
            <button
              key={text}
              type="button"
              role="menuitem"
              tabIndex={-1}
              title={reason}
              aria-disabled={disabled}
              aria-description={reason}
              // The arrow keys then go on from the item that the pointer is on.
              onPointerEnter={({ currentTarget }) => currentTarget.focus()}
              onClick={() => {
                if (disabled) return;
                onPress();
                onClose();
              }}
            >
              <Icon name={icon} />
              <span>{text}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

const itemsOf = (menu: HTMLElement | null) => [
  ...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
];

/** The next item whose name starts with the letter that the user types. */
function findByLetter(
  items: readonly HTMLElement[],
  current: number,
  { key, ctrlKey, metaKey, altKey }: KeyboardEvent,
): number | undefined {
  if (key.length !== 1 || key === ' ' || ctrlKey || metaKey || altKey) return undefined;
  const letter = key.toLocaleLowerCase();
  const ranks = items.map((_, index) => (current + 1 + index) % items.length);
  return ranks.find((index) =>
    items[index]?.textContent.trim().toLocaleLowerCase().startsWith(letter),
  );
}

/** Puts the menu where the user asked for it, or as close as the window allows. */
function place(menu: HTMLElement, { x, y }: Point): void {
  const { offsetWidth, offsetHeight } = menu;
  const isFromRight = getComputedStyle(menu).direction === 'rtl';
  const start = isFromRight ? window.innerWidth - x : x;
  const fit = (position: number, size: number, available: number) =>
    `${Math.max(0, Math.min(position, available - size))}px`;
  menu.style.insetInlineStart = fit(start, offsetWidth, window.innerWidth);
  menu.style.insetBlockStart = fit(y, offsetHeight, window.innerHeight);
}

/** Gives the focus to the first item, then back to what had it, unless the user went elsewhere. */
function useFocus(menu: { readonly current: HTMLElement | null }, at: Point): void {
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const element = menu.current;
    itemsOf(element)[0]?.focus();
    return () => {
      const isHere = element?.contains(document.activeElement) === true;
      if (isHere && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [menu, at]);
}

/** Closes the menu when the user does something else. */
function useDismissal(menu: { readonly current: HTMLElement | null }, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const leave = (event: Event) => {
      const isInside = event.target instanceof Node && menu.current?.contains(event.target);
      if (isInside !== true) close.current();
    };
    // Scrolling the list with the wheel moves what the menu is about.
    const events = ['pointerdown', 'wheel', 'resize'] as const;
    for (const event of events) window.addEventListener(event, leave, { capture: true });
    // Without `capture`: this one is when the window loses the focus, and not something in it.
    window.addEventListener('blur', leave);
    return () => {
      for (const event of events) window.removeEventListener(event, leave, { capture: true });
      window.removeEventListener('blur', leave);
    };
  }, [menu]);
}
