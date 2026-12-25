/**
 * Makes the test repositories in `.fixtures/`, to try the extension by hand.
 *   npm run fixtures                    all the missing ones
 *   npm run fixtures -- merge rename    only these, if missing
 *   npm run fixtures -- --reset         all, again from scratch
 */
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createRepository, fixtureNames, type FixtureName } from './repositories.ts';

const args = process.argv.slice(2);
const reset = args.includes('--reset');
const requested = args.filter((arg) => arg !== '--reset');

const unknown = requested.filter((name) => !fixtureNames.includes(name as FixtureName));
if (unknown.length > 0) {
  console.error(`Unknown: ${unknown.join(', ')}. Expected: ${fixtureNames.join(', ')}.`);
  process.exit(1);
}

const names = requested.length > 0 ? (requested as FixtureName[]) : fixtureNames;
await Promise.all(
  names.map(async (name) => {
    const directory = join('.fixtures', name);
    if (reset) await rm(directory, { recursive: true, force: true });
    if (existsSync(directory)) return;
    await createRepository(name, directory);
    console.log(`Made ${directory}`);
  }),
);
