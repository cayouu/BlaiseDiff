import type { Draft } from '../protocol.ts';
import { idOf } from './changes.ts';
import type { GitRepository } from './gitExtension.ts';
import { readPreparedMessage } from './operation.ts';

/** The commits being written. Their message is also the one of the Source Control view. */
export class Drafts {
  /** The commit that the user wants to amend, by repository: forgotten as soon as HEAD moves. */
  readonly #amended = new Map<string, string>();
  /** The last message that Git prepared, by repository. */
  readonly #prepared = new Map<string, string>();

  read(repository: GitRepository): Draft {
    const { HEAD } = repository.state;
    return {
      text: repository.inputBox.value,
      amend: HEAD?.commit !== undefined && this.#amended.get(idOf(repository)) === HEAD.commit,
    };
  }

  /**
   * Proposes the message that Git prepared, for a merge for instance. The Source Control view does
   * the same, but only while it is visible.
   */
  async propose(repository: GitRepository): Promise<void> {
    const { inputBox, rootUri } = repository;
    const message = await readPreparedMessage(rootUri.fsPath);
    const previous = this.#prepared.get(idOf(repository)) ?? '';
    if (message === previous) return;
    this.#prepared.set(idOf(repository), message);
    // What the user wrote stays.
    if (inputBox.value === '' || inputBox.value === previous) inputBox.value = message;
  }

  /** Keeps what the user wrote. When they start to amend, an empty message becomes the last one. */
  async write(repository: GitRepository, { text, amend }: Draft): Promise<void> {
    const { inputBox, state } = repository;
    const wasAmending = this.read(repository).amend;
    inputBox.value = text;
    if (amend === wasAmending || state.HEAD?.commit === undefined) return;

    if (amend) this.#amended.set(idOf(repository), state.HEAD.commit);
    else this.#amended.delete(idOf(repository));

    const { message } = await repository.getCommit('HEAD');
    if (amend && inputBox.value.trim() === '') inputBox.value = message;
    if (!amend && inputBox.value === message) inputBox.value = '';
  }
}
