import type { ComponentChildren } from 'preact';

interface IconProps {
  name: string;
  /** What a screen reader says of an icon that stands for a word. Without it, it says nothing. */
  label?: string;
}

export function Icon({ name, label }: IconProps) {
  const shape = `codicon codicon-${name}`;
  return label === undefined ? (
    <span class={shape} aria-hidden="true" />
  ) : (
    <span class={shape} role="img" aria-label={label} />
  );
}

interface ButtonProps {
  class?: string;
  title?: string;
  /** Read aloud instead of the content, for a button that only has an icon. */
  label?: string;
  /** The `id` of a text of the page that a screen reader says after the name. */
  describedBy?: string | undefined;
  disabled?: boolean;
  /** Why it is disabled, when the page does not say it: added to the title, and said after the name. */
  reason?: string | undefined;
  /** Whether it opens a menu. */
  'aria-haspopup'?: 'menu';
  /** Whether what it shows is there, */
  'aria-expanded'?: boolean;
  /** and its `id`. */
  'aria-controls'?: string;
  onPress: (event: MouseEvent) => void;
  children: ComponentChildren;
}

/** Unlike with the `disabled` attribute, a disabled button keeps the focus. */
export function Button(props: ButtonProps) {
  const {
    disabled = false,
    title,
    label,
    describedBy,
    reason,
    onPress,
    children,
    ...others
  } = props;
  return (
    <button
      type="button"
      {...others}
      title={reason === undefined ? title : [title, reason].filter(Boolean).join('\n')}
      aria-label={label}
      aria-describedby={describedBy}
      aria-description={reason}
      aria-disabled={disabled}
      onClick={(event) => {
        if (!disabled) onPress(event);
      }}
    >
      {children}
    </button>
  );
}
