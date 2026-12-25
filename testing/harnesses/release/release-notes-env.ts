import type { ReleaseFiles } from "@/commands/release/release-files";
import { canonicalizeExistingPath, createReleaseNotesFilesystem } from "@/commands/release/release-notes-filesystem";
import {
  type ArtifactPromoter,
  type ArtifactReader,
  type ArtifactStager,
  type PathCanonicalizer,
  type PathFileDetector,
  type PathSymlinkDetector,
  ReleaseNotesError,
} from "@/domains/release/release-notes";
import type { AtomicWriteFileSystem } from "@/lib/atomic-file-write";
import { releaseFiles } from "@testing/harnesses/release/in-memory-files";

export const RELEASE_NOTES_TEMP_DIR_PREFIX = "spx-release-notes-";
export const RELEASE_NOTES_OUTSIDE_TEMP_DIR_PREFIX = "spx-release-notes-outside-";

interface ReleaseNotesEnvOptions {
  readonly atomicWriteFileSystem?: AtomicWriteFileSystem;
  readonly beforeArtifactRead?: (path: string) => Promise<void>;
  readonly beforeDirectoryCreate?: (path: string) => Promise<void>;
  readonly beforeArtifactPromotionOpen?: (path: string) => Promise<void>;
  readonly beforeArtifactPromotion?: (path: string) => Promise<void>;
  readonly beforeFinalArtifactWrite?: (path: string) => Promise<void>;
  readonly beforeStageArtifactRead?: (path: string) => Promise<void>;
}

/** A product working tree with the production staging, promotion and read-back boundaries over it. */
export interface ReleaseNotesEnv {
  /** The product working tree the changelog is resolved and written within. */
  readonly workingDirectory: string;
  /** The injected read-back dependency over the working tree. */
  readonly readArtifact: ArtifactReader;
  /** The injected staging dependency: a path outside the working tree the agent writes before promotion. */
  readonly createArtifactStage: ArtifactStager;
  /** The injected promotion dependency: the writer of the final path. */
  readonly promoteArtifact: ArtifactPromoter;
  /** The injected canonicalizer over the working tree. */
  readonly canonicalizePath: PathCanonicalizer;
  /** The injected symlink detector over the working tree. */
  readonly isSymbolicLink: PathSymlinkDetector;
  /** The injected file detector over the working tree. */
  readonly isFile: PathFileDetector;
}

/** The environment over the working tree, whose boundaries perform their file operations through `files`. */
export async function createReleaseNotesEnv(
  files: ReleaseFiles,
  workingDirectory: string,
  options: ReleaseNotesEnvOptions = {},
): Promise<ReleaseNotesEnv> {
  const canonicalWorkingDirectory = await canonicalizeExistingPath(workingDirectory, files);
  if (canonicalWorkingDirectory === undefined) {
    throw new ReleaseNotesError(
      `Release-notes working directory cannot be canonicalized: ${workingDirectory}`,
    );
  }
  return { workingDirectory: canonicalWorkingDirectory, ...createReleaseNotesFilesystem({ ...options, files }) };
}

/** Runs the callback over a fresh in-memory working tree and removes the tree afterward. */
export async function withReleaseNotesEnv(
  callback: (env: ReleaseNotesEnv) => Promise<void>,
  options: ReleaseNotesEnvOptions = {},
): Promise<void> {
  await releaseFiles.withDirectory(RELEASE_NOTES_TEMP_DIR_PREFIX, async (workingDirectory) => {
    await callback(await createReleaseNotesEnv(releaseFiles, workingDirectory, options));
  });
}

export function partialWriteFailureAtomicFileSystem(): AtomicWriteFileSystem {
  return {
    writeFile: async (path, data) => {
      await releaseFiles.writeText(path, data.slice(0, Math.floor(data.length / 2)));
      throw new Error("Injected failure after partial temporary artifact write");
    },
    rename: (from, to) => releaseFiles.rename(from, to),
    rm: (path) => releaseFiles.remove(path),
  };
}
