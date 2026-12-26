import type { Ref } from 'preact';
import type { Translate } from '../src/core/i18n.ts';
import type { Search } from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';

interface SearchBarProps {
  /** What the field shows: what the user types, before the extension looks for it. */
  text: string;
  /** What the list has the commits of. Missing when it has them all. */
  found: Search | undefined;
  /** Whether Git is still looking. */
  isBusy: boolean;
  /** When the user types. With `isDone`, they do not want to wait for the commits. */
  onType: (text: string, isDone: boolean) => void;
  /** When the user gives up a part of what they look for. */
  onChange: (changed: Partial<Search>) => void;
  /** When the user goes back to the list with the keyboard. */
  onLeave: () => void;
  field: Ref<HTMLInputElement>;
  t: Translate;
}

/** What the user looks for among the commits: words, an author, a file or some of its lines. */
export function SearchBar(props: SearchBarProps) {
  const { text, found, isBusy, onType, onChange, onLeave, field, t } = props;
  const { author, path, lines } = found ?? {};
  const isOneLine = lines?.from === lines?.to;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      onType(text, true);
    } else if (event.key === 'Escape') {
      if (text !== '') onType('', true);
      onLeave();
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <div class="search" role="search">
      {isBusy ? (
        <span
          class="codicon codicon-loading codicon-modifier-spin late"
          role="status"
          aria-label={t('search.loading')}
        />
      ) : (
        <Icon name="search" />
      )}
      <input
        type="search"
        ref={field}
        aria-label={t('search.name')}
        placeholder={t('search.placeholder')}
        title={t('search.title')}
        value={text}
        onInput={({ currentTarget }) => onType(currentTarget.value, false)}
        onKeyDown={onKeyDown}
      />
      {author !== undefined && (
        <Criterion
          icon="account"
          name={t('search.author', { author })}
          text={author}
          remove={t('search.anyAuthor')}
          onRemove={() => onChange({ author: undefined })}
        />
      )}
      {path !== undefined && (
        <Criterion
          icon="history"
          name={
            lines
              ? t(isOneLine ? 'search.line' : 'search.lines', { ...lines, path })
              : t('search.path', { path })
          }
          text={path}
          // Lines are written as an editor does: after the file, the first one and the last one.
          end={lines && `:${lines.from}${isOneLine ? '' : `-${lines.to}`}`}
          dir="ltr"
          remove={t('search.anyPath')}
          onRemove={() => onChange({ path: undefined, lines: undefined })}
        />
      )}
    </div>
  );
}

interface CriterionProps {
  icon: string;
  /** What it leaves in the list, in full. */
  name: string;
  text: string;
  /** What follows the text, and stays when the text is too long to show whole. */
  end?: string | undefined;
  /** For a path, which reads from left to right in every language. */
  dir?: 'ltr';
  /** What its button does. */
  remove: string;
  onRemove: () => void;
}

/** A part of what the user looks for, that they did not type. */
function Criterion({ icon, name, text, end, dir, remove, onRemove }: CriterionProps) {
  return (
    <span class="criterion" role="group" aria-label={name} title={name}>
      <Icon name={icon} />
      <span class="value" dir={dir}>
        <bdi dir={dir}>{text}</bdi>
        {end}
      </span>
      <Button class="icon" title={remove} label={remove} onPress={onRemove}>
        <Icon name="close" />
      </Button>
    </span>
  );
}
