import { setTimeout as delay } from 'node:timers/promises';
import type { Git } from './run.ts';

/**
 * Reads the content of files in Git, by their hash. VS Code asks for hundreds of them at the same
 * time: a process for each one would take minutes.
 */
export class GitObjects {
  readonly #sizes: Lots<number>;
  readonly #contents: Lots<Uint8Array>;

  constructor(git: Git) {
    this.#sizes = new Lots(async (input) =>
      parseSizes(await git(['cat-file', '--batch-check'], { input })),
    );
    this.#contents = new Lots(async (input) =>
      parseContents(await git(['cat-file', '--batch'], { input })),
    );
  }

  /** In bytes. `undefined` when the repository does not have this object. */
  readSize(hash: string): Promise<number | undefined> {
    return this.#sizes.read(hash);
  }

  /** `undefined` when the repository does not have this object. */
  readContent(hash: string): Promise<Uint8Array | undefined> {
    return this.#contents.read(hash);
  }
}

/** Puts together what is asked at the same moment. */
class Lots<Answer> {
  readonly #ask: (hashes: string) => Promise<ReadonlyMap<string, Answer>>;
  #waiting = new Set<string>();
  #next: Promise<ReadonlyMap<string, Answer>> | undefined;

  constructor(ask: (hashes: string) => Promise<ReadonlyMap<string, Answer>>) {
    this.#ask = ask;
  }

  async read(hash: string): Promise<Answer | undefined> {
    this.#waiting.add(hash);
    this.#next ??= this.#start();
    return (await this.#next).get(hash);
  }

  async #start(): Promise<ReadonlyMap<string, Answer>> {
    await delay(5);
    const hashes = [...this.#waiting].join('\n');
    this.#waiting = new Set();
    this.#next = undefined;
    return this.#ask(`${hashes}\n`);
  }
}

/** Git writes a line for each object: its hash, its type and its size, or `missing`. */
function parseSizes(output: Buffer): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const line of String(output).split('\n')) {
    const [hash = '', , size] = line.split(' ');
    if (size !== undefined) sizes.set(hash, Number(size));
  }
  return sizes;
}

/** The same lines, each one with the content of the object and the end of a line after it. */
function parseContents(output: Buffer): Map<string, Uint8Array> {
  const contents = new Map<string, Uint8Array>();
  for (let end = output.indexOf('\n'), start = 0; end >= 0; end = output.indexOf('\n', start)) {
    const [hash = '', , size] = output.toString('latin1', start, end).split(' ');
    start = end + 1;
    if (size === undefined) continue;
    contents.set(hash, output.subarray(start, start + Number(size)));
    start += Number(size) + 1;
  }
  return contents;
}
