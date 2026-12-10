import { join, resolve } from "node:path";

import { gitToplevelReader, type ResolvedProductDir, resolveProductDir } from "@/domains/config/root";
import { type CliIo, createCliInvocation } from "@/interfaces/cli/product-context";
import { GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import type { TerminalText } from "@/lib/terminal-text/terminal-text";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import {
  createRecordingGitRunner,
  type GitRepositoryState,
  type RecordingGitRunner,
} from "@testing/harnesses/test-environment/recording-git-runner";

const GIT_SUCCESS_EXIT_CODE = 0;
const GIT_NOT_A_REPOSITORY_EXIT_CODE = 128;

const TEST_IO: CliIo = {
  writeStdout: () => undefined,
  writeStderr: () => undefined,
  writePassThrough: () => undefined,
  writePassThroughError: () => undefined,
  setExitCode: () => undefined,
  exit: (exitCode) => {
    throw new Error(`unexpected config root test exit ${exitCode}`);
  },
};

/** A repository state whose `git rev-parse --show-toplevel` names the worktree root. */
export function worktreeRootState(worktreeRoot: string): GitRepositoryState {
  return {
    commands: [{
      args: [...GIT_SHOW_TOPLEVEL_ARGS],
      exitCode: GIT_SUCCESS_EXIT_CODE,
      stdout: worktreeRoot,
      stderr: "",
    }],
  };
}

/** A repository state in which `git rev-parse --show-toplevel` fails, as it does outside a worktree. */
function outsideWorktreeState(): GitRepositoryState {
  return {
    commands: [{
      args: [...GIT_SHOW_TOPLEVEL_ARGS],
      exitCode: GIT_NOT_A_REPOSITORY_EXIT_CODE,
      stdout: "",
      stderr: "",
    }],
  };
}

/** A worktree root and a subdirectory two levels below it, held in an in-memory file tree. */
export function generatedWorktree(): { readonly root: string; readonly subdirectory: string } {
  const root = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const subdirectory = join(
    root,
    sampleConfigTestValue(CONFIG_TEST_GENERATOR.key()),
    sampleConfigTestValue(CONFIG_TEST_GENERATOR.key()),
  );
  createInMemoryFileTree().writeDirectory(subdirectory);
  return { root, subdirectory };
}

/** Resolves the product directory from the invocation directory through the recording git runner. */
export function resolveProductDirThrough(git: RecordingGitRunner, invocationDir: string): ResolvedProductDir {
  return resolveProductDir(invocationDir, { readGitToplevel: gitToplevelReader(git) });
}

export type ProductRootObservation = {
  readonly actualProductDir: string;
  readonly expectedProductDir: string;
  readonly invocationDir: string;
  readonly receivedCwd: string | undefined;
  readonly warning: TerminalText | undefined;
};

export type InvocationRootObservation = {
  readonly context: ReturnType<ReturnType<typeof createCliInvocation>["resolveProductContext"]>;
  readonly expectedInvocationDir: string;
  readonly observedInvocationDir: string;
  readonly writtenWarning: TerminalText | undefined;
};

type SyncObservationConsumer<T> = (observation: T) => void;

function observeRootFrom(
  invocationDir: (worktree: ReturnType<typeof generatedWorktree>) => string,
): ProductRootObservation {
  const worktree = generatedWorktree();
  const git = createRecordingGitRunner(worktreeRootState(worktree.root));
  const from = invocationDir(worktree);
  const resolved = resolveProductDirThrough(git, from);
  return {
    actualProductDir: resolved.productDir,
    expectedProductDir: worktree.root,
    invocationDir: from,
    receivedCwd: git.received[0]?.cwd,
    warning: resolved.warning,
  };
}

export function withProductDirectoryRootObservation(consume: SyncObservationConsumer<ProductRootObservation>): void {
  consume(observeRootFrom((worktree) => worktree.root));
}

export function withSubdirectoryRootObservation(consume: SyncObservationConsumer<ProductRootObservation>): void {
  consume(observeRootFrom((worktree) => worktree.subdirectory));
}

export function withDirectoryOptionObservation(consume: SyncObservationConsumer<InvocationRootObservation>): void {
  const invocationDirectory = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const directoryOption = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
  const expected = resolve(invocationDirectory, directoryOption);
  let observed = "";
  const invocation = createCliInvocation({
    readDirectoryOption: () => directoryOption,
    processCwd: () => invocationDirectory,
    resolveProductDir: (effectiveInvocationDir) => {
      observed = effectiveInvocationDir;
      return { productDir: effectiveInvocationDir };
    },
    writeWarning: () => undefined,
    io: TEST_IO,
  });

  consume({
    context: invocation.resolveProductContext(),
    expectedInvocationDir: expected,
    observedInvocationDir: observed,
    writtenWarning: undefined,
  });
}

export function withInvocationDirectoryObservation(
  consume: SyncObservationConsumer<InvocationRootObservation>,
): void {
  const invocationDirectory = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  let observed = "";
  const invocation = createCliInvocation({
    readDirectoryOption: () => undefined,
    processCwd: () => invocationDirectory,
    resolveProductDir: (effectiveInvocationDir) => {
      observed = effectiveInvocationDir;
      return { productDir: effectiveInvocationDir };
    },
    writeWarning: () => undefined,
    io: TEST_IO,
  });

  consume({
    context: invocation.resolveProductContext(),
    expectedInvocationDir: invocationDirectory,
    observedInvocationDir: observed,
    writtenWarning: undefined,
  });
}

export function withNonWorktreeRootObservation(consume: SyncObservationConsumer<InvocationRootObservation>): void {
  const invocationDirectory = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const git = createRecordingGitRunner(outsideWorktreeState());
  let writtenWarning: TerminalText | undefined;
  const invocation = createCliInvocation({
    readDirectoryOption: () => undefined,
    processCwd: () => invocationDirectory,
    resolveProductDir: (effectiveInvocationDir) => resolveProductDirThrough(git, effectiveInvocationDir),
    writeWarning: (warning) => {
      writtenWarning = warning;
    },
    io: TEST_IO,
  });

  const context = invocation.resolveProductContext();
  consume({
    context,
    expectedInvocationDir: invocationDirectory,
    observedInvocationDir: context.effectiveInvocationDir,
    writtenWarning,
  });
}
