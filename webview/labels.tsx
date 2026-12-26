import type { Translate } from '../src/core/i18n.ts';
import type { Label } from '../src/protocol.ts';
import { Icon } from './controls.tsx';

interface LabelsProps {
  labels: readonly Label[];
  t: Translate;
}

/** The branches and the tags that are on a commit, or the name of a stash. */
export function Labels({ labels, t }: LabelsProps) {
  if (labels.length === 0) return null;
  const names = labels.map(({ kind, name }) => `${name} (${t(`label.${kind}`)})`);
  return (
    <span class="labels" title={names.join('\n')}>
      {labels.map(({ kind, name }) => (
        <span key={`${kind} ${name}`} class="label" data-kind={kind} data-name={name}>
          <Icon name={labelIcons[kind]} label={t(`label.${kind}`)} />
          <bdi dir="ltr">{name}</bdi>
        </span>
      ))}
    </span>
  );
}

export const labelIcons: Readonly<Record<Label['kind'], string>> = {
  head: 'target',
  currentBranch: 'check',
  branch: 'git-branch',
  remoteBranch: 'cloud',
  tag: 'tag',
  stash: 'git-stash',
};
