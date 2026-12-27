import type { Ref } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { Translate } from '../src/core/i18n.ts';
import type { Search } from '../src/protocol.ts';
import { Button, Icon } from './controls.tsx';
import { formatDay, startOfDay } from './dates.ts';

interface SearchBarProps {
  /** What the fields show: what the user types, before the extension looks for it. */
  wanted: Search;
  /** What the list has the commits of. Missing when it has them all. */
  found: Search | undefined;
  /** Whether Git is still looking. */
  isBusy: boolean;
  /** When the user changes it. With `isDone`, they do not want to wait for the commits. */
  onChange: (changed: Partial<Search>, isDone: boolean) => void;
  /** When the user goes back to the list with the keyboard. */
  onLeave: () => void;
  field: Ref<HTMLInputElement>;
  t: Translate;
}

/**
 * What the user looks for among the commits: words, an author, a file or some of its lines and, in
 * a second row, dates and what the commits changed.
 */
export function SearchBar(props: SearchBarProps) {
  const { wanted, found, isBusy, onChange, onLeave, field, t } = props;
  const { author, path, lines } = found ?? {};
  const { text, content = '', since, until } = wanted;
  const [isOpen, open] = useState(false);
  const hasMore = content !== '' || since !== undefined || until !== undefined;
  const isMoreShown = isOpen || hasMore;
  const isOneLine = lines?.from === lines?.to;
  const moreId = useId();

  /** For a field where the user types this part of what they look for. */
  const typeIn = (part: 'text' | 'content', typed: string) => ({
    value: typed,
    onInput: ({ currentTarget }: { currentTarget: HTMLInputElement }) =>
      onChange({ [part]: currentTarget.value }, false),
    onKeyDown(event: KeyboardEvent) {
      // The key is for the input method, which is still turning what the user types into words.
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        onChange({ [part]: typed }, true);
      } else if (event.key === 'Escape') {
        if (typed !== '') onChange({ [part]: '' }, true);
        onLeave();
      } else {
        return;
      }
      event.preventDefault();
    },
  });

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
        {...typeIn('text', text)}
      />
      <Button
        class="icon"
        title={t(isMoreShown ? 'search.less' : 'search.more')}
        label={t('search.more')}
        aria-expanded={isMoreShown}
        aria-controls={moreId}
        onPress={() => {
          open(!isMoreShown);
          if (hasMore) onChange({ content: undefined, since: undefined, until: undefined }, true);
        }}
      >
        <Icon name="list-filter" />
      </Button>
      {author !== undefined && (
        <Criterion
          icon="account"
          name={t('search.author', { author })}
          text={author}
          remove={t('search.anyAuthor')}
          onRemove={() => onChange({ author: undefined }, true)}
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
          onRemove={() => onChange({ path: undefined, lines: undefined }, true)}
        />
      )}
      <div class="more" id={moreId} hidden={!isMoreShown}>
        <DayField
          name={t('search.since')}
          time={since}
          onChange={(time) => onChange({ since: time }, false)}
        />
        <DayField
          name={t('search.until')}
          isLast
          time={until}
          onChange={(time) => onChange({ until: time }, false)}
        />
        <input
          type="search"
          aria-label={t('search.content')}
          placeholder={t('search.content')}
          title={t('search.contentTitle')}
          {...typeIn('content', content)}
        />
      </div>
    </div>
  );
}

interface DayFieldProps {
  name: string;
  /** Whether the time is the end of the day, and not its start. */
  isLast?: boolean;
  time: number | undefined;
  onChange: (time: number | undefined) => void;
}

/** A day that the user types or picks, where they are. */
function DayField({ name, isLast = false, time, onChange }: DayFieldProps) {
  const [typed, type] = useState('');
  const timeOf = (day: string) => startOfDay(day, isLast ? 1 : 0);
  return (
    <label>
      {name}{' '}
      <input
        type="date"
        // Otherwise, a year could have six digits.
        max="9999-12-31"
        // While the user types a year, it is the one of a day that no commit can be from.
        value={timeOf(typed) === time ? typed : formatDay(time, isLast)}
        onInput={({ currentTarget: { value } }) => {
          type(value);
          if (timeOf(value) !== time) onChange(timeOf(value));
        }}
      />
    </label>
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
