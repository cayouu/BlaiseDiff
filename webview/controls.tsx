import type { ComponentChildren } from 'preact';

export function Icon({ name }: { name: string }) {
  return <span class={`codicon codicon-${name}`} aria-hidden="true" />;
}

interface ButtonProps {
  class?: string;
  title?: string;
  /** Read aloud instead of the content, for a button that only has an icon. */
  label?: string;
  disabled?: boolean;
  onPress: () => void;
  children: ComponentChildren;
}

/** Unlike with the `disabled` attribute, a disabled button keeps the focus. */
export function Button({ disabled = false, label, onPress, children, ...others }: ButtonProps) {
  return (
    <button
      type="button"
      {...others}
      aria-label={label}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onPress();
      }}
    >
      {children}
    </button>
  );
}
