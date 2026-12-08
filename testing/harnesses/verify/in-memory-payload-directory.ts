/**
 * The payload-directory lifecycle over an in-memory repository: the checkout stands detached at an
 * empty base commit while its file is committed on a branch, every store write lands in the in-memory
 * file system, and symbolic links are held as a table the path resolver follows.
 *
 * @module harnesses/verify/in-memory-payload-directory
 */

import { join, posix } from "node:path";

import { ERROR_CODE_NOT_FOUND, STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository } from "@testing/harnesses/verify/in-memory-repository";
import {
  createPayloadRunLifecycle,
  payloadDirectoryOf,
  type PayloadRun,
  type PayloadRunLifecycle,
  samplePayloadFileName,
} from "@testing/harnesses/verify/payload-run";
import type { ScriptedRepository } from "@testing/harnesses/verify/scripted-repository";

const HEAD_COMMIT_MESSAGE = "Add the verified file";

/**
 * A resolver of symbolic links held in a table: a path resolves by replacing its longest linked prefix
 * with that link's target until no prefix is linked, and fails as a missing path fails on the file
 * system when nothing exists at the result.
 */
function createLinkedPathResolver(fs: StateStoreFileSystem): {
  readonly links: Map<string, string>;
  readonly realpath: (path: string) => Promise<string>;
} {
  const links = new Map<string, string>();
  const resolveLinks = (path: string): string => {
    let resolved = posix.normalize(path);
    for (let followed = 0; followed <= links.size; followed += 1) {
      const linked = [...links.keys()]
        .filter((link) => resolved === link || resolved.startsWith(`${link}/`))
        .sort((left, right) => right.length - left.length)
        .at(0);
      if (linked === undefined) return resolved;
      resolved = posix.join(links.get(linked) ?? linked, resolved.slice(linked.length));
    }
    return resolved;
  };
  return {
    links,
    realpath: async (path) => {
      const resolved = resolveLinks(path);
      try {
        await fs.lstat(resolved);
      } catch {
        throw Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`), { code: ERROR_CODE_NOT_FOUND });
      }
      return resolved;
    },
  };
}

/**
 * The payload-directory lifecycle over an in-memory repository, with the reads and writes a test stages
 * through the same in-memory file system.
 */
export interface InMemoryPayloadDirectoryRepository extends PayloadRunLifecycle {
  readonly productDir: string;
  readonly repository: ScriptedRepository;
  readonly fs: StateStoreFileSystem;
  /** Add a linked worktree detached at the base commit and return its root. */
  linkWorktree(): string;
  /** Whether `path` names a directory that exists. */
  isDirectory(path: string): Promise<boolean>;
  /** Write `content` as a generated file name in `run`'s payload directory, and return that run-relative name. */
  stageRunPayload(run: PayloadRun, content: string): Promise<string>;
  /**
   * Stage `content` in a file of the product directory outside `run`'s payload directory, plus a symbolic
   * link to it inside the payload directory, and return the outside file's path and the link's name.
   */
  stageEscapingPayload(
    run: PayloadRun,
    content: string,
  ): Promise<{ readonly outsidePath: string; readonly linkName: string }>;
}

/** Build the payload-directory repository in memory and hand it to the callback. */
export async function withInMemoryPayloadDirectoryRepository<T>(
  callback: (payloads: InMemoryPayloadDirectoryRepository) => Promise<T>,
): Promise<T> {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { productDir } = repository;
  const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  const baseCommit = repository.headCommit();
  const headCommit = repository.commit({ [layout.filePath]: HEAD_COMMIT_MESSAGE }, HEAD_COMMIT_MESSAGE);
  repository.setBranch(layout.headBranch, headCommit);
  repository.detachHead(baseCommit);
  const resolver = createLinkedPathResolver(fs);
  const readPayloadSource = async (path: string): Promise<string> => fs.readFile(path, STATE_STORE_TEXT_ENCODING);
  return callback({
    productDir,
    repository,
    fs,
    ...createPayloadRunLifecycle({
      productDir,
      filePath: layout.filePath,
      git: repository.git,
      fs,
      realpath: resolver.realpath,
      readPayloadSource,
    }),
    linkWorktree: () => {
      const worktreeDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.linkedWorktreeRoot(productDir));
      repository.addWorktree(worktreeDir, { detachedAt: baseCommit });
      return worktreeDir;
    },
    isDirectory: async (path) => {
      try {
        return (await fs.lstat(path)).isDirectory();
      } catch {
        return false;
      }
    },
    stageRunPayload: async (run, content) => {
      const name = samplePayloadFileName();
      await fs.writeFile(join(payloadDirectoryOf(run), name), content);
      return name;
    },
    stageEscapingPayload: async (run, content) => {
      const outsidePath = join(productDir, samplePayloadFileName());
      await fs.writeFile(outsidePath, content);
      const linkName = samplePayloadFileName();
      resolver.links.set(join(payloadDirectoryOf(run), linkName), outsidePath);
      return { outsidePath, linkName };
    },
  });
}
