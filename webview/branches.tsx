import type { Translate } from '../src/core/i18n.ts';
import type { Branch } from '../src/protocol.ts';

interface BranchOptionsProps {
  branches: readonly Branch[];
  t: Translate;
}

/** What a list offers to choose a branch: the local ones, then those of the remotes. */
export function BranchOptions({ branches, t }: BranchOptionsProps) {
  const group = (label: string, isRemote: boolean) => {
    const all = branches.filter((branch) => branch.isRemote === isRemote);
    return (
      all.length > 0 && (
        <optgroup label={label}>
          {all.map(({ ref, name }) => (
            <option key={ref} value={ref}>
              {name}
            </option>
          ))}
        </optgroup>
      )
    );
  };
  return (
    <>
      {group(t('comparison.branches'), false)}
      {group(t('comparison.remoteBranches'), true)}
    </>
  );
}
