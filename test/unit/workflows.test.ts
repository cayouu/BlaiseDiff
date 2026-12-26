import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../../package.json' with { type: 'json' };

const FOLDER = '.github/workflows';
const workflows = readdirSync(FOLDER).map((name) => ({
  name,
  text: readFileSync(`${FOLDER}/${name}`, 'utf8'),
}));
const release = workflows.find(({ name }) => name === 'release.yml')?.text ?? '';

it.each(workflows)('pins every action of $name to a commit', ({ text }) => {
  const actions = [...text.matchAll(/^\s*(?:- )?uses: (\S+)/gm)].map((match) => match[1]);

  expect(actions).not.toEqual([]);
  for (const action of actions) {
    // A tag can move to other code: a commit cannot. Only the workflows of this repository go
    // without one.
    expect(action).toMatch(
      /^(\.\/\.github\/workflows\/[\w-]+\.yml|[\w.-]+\/[\w.-]+@[0-9a-f]{40})$/,
    );
  }
});

it('publishes the package that the tests made, under the name of the manifest', () => {
  const { name, publisher, scripts } = manifest;

  // The package job of ci.yml makes dist/<name>-<version>.vsix, and the release runs that job.
  expect(scripts.package).toContain('--out dist/');
  expect(release).toContain('uses: ./.github/workflows/ci.yml');
  expect(release).toContain(`--packagePath "dist/${name}-\${GITHUB_REF_NAME#v}.vsix"`);
  expect(release).toContain(`itemName=${publisher}.${name}\n`);
});

it('makes a GitHub release of what the Marketplace has, and lets nothing else write', () => {
  const job = release.slice(release.indexOf('\n  github-release:\n'));

  expect(job).toContain('needs: publish\n');
  expect(job).toContain('contents: write\n');
  expect(workflows.flatMap(({ text }) => text.match(/contents: write/g) ?? [])).toHaveLength(1);
});

describe('the notes of a release', () => {
  const readNotes = (...given: string[]) =>
    spawnSync(process.execPath, ['scripts/releaseNotes.ts', ...given], { encoding: 'utf8' });

  it('are what the changelog says of the version, without its title', () => {
    const { status, stdout } = readNotes('1.0.0');

    expect(status).toBe(0);
    expect(stdout).toMatch(/^The first version\. /);
    expect(stdout).toMatch(/the colours of your theme\.\n$/);
    // From the version of the package to the one before it.
    expect(readNotes(manifest.version).stdout).not.toMatch(/^(## |The first version)/m);
  });

  it.each([['9.9.9'], ['1.0'], []])('are missing for %s, which stops the release', (...given) => {
    const { status, stdout, stderr } = readNotes(...given);

    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('CHANGELOG.md says nothing of');
  });
});

it('lets only the release ask GitHub who it is, and only to publish', () => {
  const asking = workflows.filter(({ text }) => text.includes('id-token'));

  // Trusted publishing: that permission is what the Marketplace gives a credential for.
  expect(asking.map(({ name }) => name)).toEqual(['release.yml']);
  expect(release.match(/id-token: write/g)).toHaveLength(1);
  expect(release.indexOf('id-token: write')).toBeGreaterThan(release.indexOf('\n  publish:\n'));
  expect(release).toContain('vsce publish --oidc ');
});
