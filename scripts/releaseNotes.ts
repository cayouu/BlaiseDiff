/** Prints what CHANGELOG.md says of a version, such as `1.0.1`: the notes of its GitHub release. */
import { readFileSync } from 'node:fs';

const version = process.argv[2] ?? '';

const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
const section = sections.find((each) => each.split(/\s/, 1)[0] === version);
const notes = section?.slice(section.indexOf('\n')).trim();

if (!notes) {
  console.error(`CHANGELOG.md says nothing of “${version}”.`);
  process.exit(1);
}
console.log(notes);
