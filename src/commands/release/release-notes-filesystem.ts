import { randomBytes } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";

import {
  type ArtifactPromoter,
  type ArtifactReader,
  type ArtifactStage,
  type ArtifactStager,
  type PathCanonicalizer,
  type PathFileDetector,
  type PathSymlinkDetector,
  ReleaseNotesError,
} from "@/domains/release/release-notes";
import { type AtomicWriteFileSystem, type RandomBytes, writeFileAtomic } from "@/lib/atomic-file-write";

import {
  PRODUCT_RELEASE_FILES,
  releaseAtomicWriteFileSystem,
  type ReleaseFileHandle,
  type ReleaseFiles,
  type ReleaseFileStats,
} from "./release-files";

const FILE_NOT_FOUND_ERROR_CODE = "ENOENT";
const NOT_DIRECTORY_ERROR_CODE = "ENOTDIR";
const RETARGETED_ARTIFACT_ERROR = "Opened changelog path changed before read-back validation completed";
const RETARGETED_PROMOTION_ERROR = "Changelog promotion target changed before final write";
const STAGING_DIRECTORY_PREFIX = "spx-release-notes-stage-";
const STAGING_FILE_NAME = "CHANGELOG.md";
const FILE_ALREADY_EXISTS_ERROR_CODE = "EEXIST";

export interface ReleaseNotesFilesystem {
  readonly readArtifact: ArtifactReader;
  readonly createArtifactStage: ArtifactStager;
  readonly promoteArtifact: ArtifactPromoter;
  readonly canonicalizePath: PathCanonicalizer;
  readonly isSymbolicLink: PathSymlinkDetector;
  readonly isFile: PathFileDetector;
}

export interface ReleaseNotesFilesystemOptions {
  readonly files?: ReleaseFiles;
  readonly atomicWriteFileSystem?: AtomicWriteFileSystem;
  readonly atomicWriteRandomBytes?: RandomBytes;
  readonly beforeArtifactRead?: (path: string) => Promise<void>;
  readonly beforeDirectoryCreate?: (path: string) => Promise<void>;
  readonly beforeArtifactPromotionOpen?: (path: string) => Promise<void>;
  readonly beforeArtifactPromotion?: (path: string) => Promise<void>;
  readonly beforeFinalArtifactWrite?: (path: string) => Promise<void>;
  readonly beforeStageArtifactRead?: (path: string) => Promise<void>;
}

export function createReleaseNotesFilesystem(options: ReleaseNotesFilesystemOptions = {}): ReleaseNotesFilesystem {
  const files = options.files ?? PRODUCT_RELEASE_FILES;
  return {
    readArtifact: (path, expectedCanonicalPath) =>
      readCanonicalArtifactWithoutFollowingFinalSymlink(
        files,
        path,
        expectedCanonicalPath,
        options.beforeArtifactRead,
        path === expectedCanonicalPath ? options.beforeStageArtifactRead : undefined,
      ),
    createArtifactStage: async (_targetCanonicalPath, existingContent) => {
      return await createReleaseNotesArtifactStage(files, existingContent);
    },
    promoteArtifact: (stagedCanonicalPath, targetCanonicalPath, content) =>
      promoteReleaseNotesArtifact(files, stagedCanonicalPath, targetCanonicalPath, content, options),
    canonicalizePath: (path) => canonicalizeExistingPath(path, files),
    isSymbolicLink: (path) => detectSymbolicLink(files, path),
    isFile: (path) => detectFile(files, path),
  };
}

async function createReleaseNotesArtifactStage(files: ReleaseFiles, existingContent?: string): Promise<ArtifactStage> {
  const stageWorkingDirectory = await files.makeStageDirectory(STAGING_DIRECTORY_PREFIX);
  const canonicalStageDirectory = await canonicalizeExistingPath(stageWorkingDirectory, files);
  if (canonicalStageDirectory === undefined) {
    throw new ReleaseNotesError(
      `Release-notes staging directory cannot be canonicalized: ${stageWorkingDirectory}`,
    );
  }
  const stagePath = join(canonicalStageDirectory, STAGING_FILE_NAME);
  if (existingContent !== undefined) {
    await writeArtifactInVerifiedDirectory(
      files,
      canonicalStageDirectory,
      STAGING_FILE_NAME,
      existingContent,
      RETARGETED_ARTIFACT_ERROR,
    );
  }
  return {
    workingDirectory: canonicalStageDirectory,
    path: stagePath,
    cleanup: async () => {
      await files.removeTree(canonicalStageDirectory);
    },
  };
}

async function promoteReleaseNotesArtifact(
  files: ReleaseFiles,
  _stagedCanonicalPath: string,
  targetCanonicalPath: string,
  _content: string,
  options: ReleaseNotesFilesystemOptions,
): Promise<void> {
  const targetDirectory = dirname(targetCanonicalPath);
  await ensureCanonicalDirectory(files, targetDirectory, options);
  await promoteIntoVerifiedDirectory(files, targetCanonicalPath, _content, options);
  const promotedCanonicalPath = await canonicalizeExistingPath(targetCanonicalPath, files);
  if (promotedCanonicalPath !== targetCanonicalPath) {
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetCanonicalPath}`);
  }
}

async function ensureCanonicalDirectory(
  files: ReleaseFiles,
  targetDirectory: string,
  options: ReleaseNotesFilesystemOptions,
): Promise<void> {
  const canonicalTargetDirectory = await canonicalizeExistingPath(targetDirectory, files);
  if (canonicalTargetDirectory !== undefined) {
    if (canonicalTargetDirectory !== targetDirectory) {
      throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetDirectory}`);
    }
    return;
  }
  const nearestDirectory = await nearestExistingVerifiedDirectoryPath(files, targetDirectory);
  await createVerifiedDirectoryDescendants(files, nearestDirectory, targetDirectory, options);
}

async function createVerifiedDirectoryDescendants(
  files: ReleaseFiles,
  parentCanonicalPath: string,
  targetDirectory: string,
  options: ReleaseNotesFilesystemOptions,
): Promise<void> {
  if (parentCanonicalPath === targetDirectory) return;
  const [nextSegment] = relative(parentCanonicalPath, targetDirectory).split(sep);
  if (nextSegment.length === 0) {
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetDirectory}`);
  }
  const childCanonicalPath = join(parentCanonicalPath, nextSegment);
  await createVerifiedDirectoryChild(files, parentCanonicalPath, childCanonicalPath, options);
  await createVerifiedDirectoryDescendants(files, childCanonicalPath, targetDirectory, options);
}

async function createVerifiedDirectoryChild(
  files: ReleaseFiles,
  parentCanonicalPath: string,
  childCanonicalPath: string,
  options: ReleaseNotesFilesystemOptions,
): Promise<void> {
  const parentHandle = await openVerifiedDirectory(files, parentCanonicalPath, RETARGETED_PROMOTION_ERROR);
  try {
    await options.beforeDirectoryCreate?.(childCanonicalPath);
    await assertDirectoryStillMatches(files, parentCanonicalPath, parentHandle.stats, RETARGETED_PROMOTION_ERROR);
    try {
      await files.makeDirectory(childCanonicalPath);
    } catch (error) {
      if (!isFileAlreadyExistsError(error)) {
        throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${childCanonicalPath}`);
      }
    }
    await assertDirectoryStillMatches(files, parentCanonicalPath, parentHandle.stats, RETARGETED_PROMOTION_ERROR);
  } finally {
    await parentHandle.handle.close();
  }

  const childHandle = await openVerifiedDirectory(files, childCanonicalPath, RETARGETED_PROMOTION_ERROR);
  try {
    await assertDirectoryStillMatches(files, childCanonicalPath, childHandle.stats, RETARGETED_PROMOTION_ERROR);
  } finally {
    await childHandle.handle.close();
  }
}

async function promoteIntoVerifiedDirectory(
  files: ReleaseFiles,
  targetCanonicalPath: string,
  content: string,
  options: ReleaseNotesFilesystemOptions,
): Promise<void> {
  const targetDirectory = dirname(targetCanonicalPath);
  const directoryHandle = await openVerifiedDirectory(files, targetDirectory, RETARGETED_PROMOTION_ERROR);
  try {
    await assertDirectoryStillMatches(files, targetDirectory, directoryHandle.stats, RETARGETED_PROMOTION_ERROR);
    await assertPromotionTargetStillMatches(files, targetCanonicalPath);
    await options.beforeArtifactPromotionOpen?.(targetCanonicalPath);
    await assertDirectoryStillMatches(files, targetDirectory, directoryHandle.stats, RETARGETED_PROMOTION_ERROR);
    await assertPromotionTargetStillMatches(files, targetCanonicalPath);
    await options.beforeFinalArtifactWrite?.(targetCanonicalPath);
    await assertDirectoryStillMatches(files, targetDirectory, directoryHandle.stats, RETARGETED_PROMOTION_ERROR);
    await assertPromotionTargetStillMatches(files, targetCanonicalPath);
    await writeFileAtomic(
      targetCanonicalPath,
      content,
      {
        fs: verifiedPromotionAtomicFileSystem(
          files,
          targetDirectory,
          targetCanonicalPath,
          directoryHandle.stats,
          options,
        ),
        randomBytes: options.atomicWriteRandomBytes ?? randomBytes,
      },
    );
    await assertDirectoryStillMatches(files, targetDirectory, directoryHandle.stats, RETARGETED_PROMOTION_ERROR);
    const promotedCanonicalPath = await canonicalizeExistingPath(targetCanonicalPath, files);
    if (promotedCanonicalPath !== targetCanonicalPath) {
      throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetCanonicalPath}`);
    }
  } catch (error) {
    if (error instanceof ReleaseNotesError) throw error;
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetCanonicalPath}`);
  } finally {
    await directoryHandle.handle.close();
  }
}

function verifiedPromotionAtomicFileSystem(
  files: ReleaseFiles,
  targetDirectory: string,
  targetCanonicalPath: string,
  openedDirectory: ReleaseFileStats,
  options: ReleaseNotesFilesystemOptions,
): AtomicWriteFileSystem {
  const fs = options.atomicWriteFileSystem ?? releaseAtomicWriteFileSystem(files);
  return {
    writeFile: async (path, data) => {
      await assertDirectoryStillMatches(files, targetDirectory, openedDirectory, RETARGETED_PROMOTION_ERROR);
      await fs.writeFile(path, data);
      await assertDirectoryStillMatches(files, targetDirectory, openedDirectory, RETARGETED_PROMOTION_ERROR);
      const temporaryCanonicalPath = await canonicalizeExistingPath(path, files);
      if (temporaryCanonicalPath !== path) {
        throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${path}`);
      }
    },
    rename: async (from, to) => {
      await options.beforeArtifactPromotion?.(targetCanonicalPath);
      await assertDirectoryStillMatches(files, targetDirectory, openedDirectory, RETARGETED_PROMOTION_ERROR);
      await assertPromotionTargetStillMatches(files, targetCanonicalPath);
      await fs.rename(from, to);
    },
    rm: (path, removeOptions) => fs.rm(path, removeOptions),
  };
}

async function writeArtifactInVerifiedDirectory(
  files: ReleaseFiles,
  directoryCanonicalPath: string,
  fileName: string,
  content: string,
  errorMessage: string,
): Promise<void> {
  const directoryHandle = await openVerifiedDirectory(files, directoryCanonicalPath, errorMessage);
  try {
    await assertDirectoryStillMatches(files, directoryCanonicalPath, directoryHandle.stats, errorMessage);
    const targetCanonicalPath = join(directoryCanonicalPath, fileName);
    const handle = await openWritableArtifact(files, targetCanonicalPath, errorMessage);
    try {
      const openedArtifact = await handle.stat();
      await assertOpenedTargetStillMatches(files, targetCanonicalPath, openedArtifact, errorMessage);
      await handle.replaceText(content);
    } finally {
      await handle.close();
    }
    await assertDirectoryStillMatches(files, directoryCanonicalPath, directoryHandle.stats, errorMessage);
  } finally {
    await directoryHandle.handle.close();
  }
}

interface VerifiedDirectoryHandle {
  readonly handle: ReleaseFileHandle;
  readonly stats: ReleaseFileStats;
}

async function openVerifiedDirectory(
  files: ReleaseFiles,
  directoryCanonicalPath: string,
  errorMessage: string,
): Promise<VerifiedDirectoryHandle> {
  try {
    const handle = await files.openDirectory(directoryCanonicalPath);
    return {
      handle,
      stats: await handle.stat(),
    };
  } catch {
    throw new ReleaseNotesError(`${errorMessage}: ${directoryCanonicalPath}`);
  }
}

async function nearestExistingVerifiedDirectoryPath(files: ReleaseFiles, targetDirectory: string): Promise<string> {
  const existingDirectoryPath = await nearestExistingDirectoryPath(files, targetDirectory);
  const canonicalPath = await canonicalizeExistingPath(existingDirectoryPath, files);
  if (canonicalPath !== existingDirectoryPath) {
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetDirectory}`);
  }
  const directoryHandle = await openVerifiedDirectory(files, existingDirectoryPath, RETARGETED_PROMOTION_ERROR);
  try {
    await assertDirectoryStillMatches(files, existingDirectoryPath, directoryHandle.stats, RETARGETED_PROMOTION_ERROR);
  } finally {
    await directoryHandle.handle.close();
  }
  return existingDirectoryPath;
}

async function nearestExistingDirectoryPath(files: ReleaseFiles, path: string): Promise<string> {
  const canonicalPath = await canonicalizeExistingPath(path, files);
  if (canonicalPath !== undefined) {
    return path;
  }
  const parentPath = dirname(path);
  if (parentPath === path) {
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${path}`);
  }
  return await nearestExistingDirectoryPath(files, parentPath);
}

async function openWritableArtifact(
  files: ReleaseFiles,
  targetCanonicalPath: string,
  errorMessage: string,
): Promise<ReleaseFileHandle> {
  try {
    return await files.openForWriting(targetCanonicalPath);
  } catch (error) {
    if (!isMissingPathError(error)) {
      throw new ReleaseNotesError(`${errorMessage}: ${targetCanonicalPath}`);
    }
  }
  try {
    return await files.createForWriting(targetCanonicalPath);
  } catch (error) {
    if (isFileAlreadyExistsError(error)) {
      return await openWritableArtifact(files, targetCanonicalPath, errorMessage);
    }
    throw new ReleaseNotesError(`${errorMessage}: ${targetCanonicalPath}`);
  }
}

async function assertDirectoryStillMatches(
  files: ReleaseFiles,
  directoryCanonicalPath: string,
  openedDirectory: ReleaseFileStats,
  errorMessage: string,
): Promise<void> {
  const currentCanonicalPath = await canonicalizeExistingPath(directoryCanonicalPath, files);
  if (currentCanonicalPath !== directoryCanonicalPath) {
    throw new ReleaseNotesError(`${errorMessage}: ${directoryCanonicalPath}`);
  }
  const currentDirectory = await files.stat(directoryCanonicalPath);
  if (!isSameArtifactIdentity(openedDirectory, currentDirectory)) {
    throw new ReleaseNotesError(`${errorMessage}: ${directoryCanonicalPath}`);
  }
}

async function assertOpenedTargetStillMatches(
  files: ReleaseFiles,
  targetCanonicalPath: string,
  openedArtifact: ReleaseFileStats,
  errorMessage: string,
): Promise<void> {
  const currentCanonicalPath = await canonicalizeExistingPath(targetCanonicalPath, files);
  if (currentCanonicalPath !== targetCanonicalPath) {
    throw new ReleaseNotesError(`${errorMessage}: ${targetCanonicalPath}`);
  }
  const currentArtifact = await files.stat(targetCanonicalPath);
  if (!isSameArtifactIdentity(openedArtifact, currentArtifact)) {
    throw new ReleaseNotesError(`${errorMessage}: ${targetCanonicalPath}`);
  }
}

async function assertPromotionTargetStillMatches(files: ReleaseFiles, targetCanonicalPath: string): Promise<void> {
  const currentCanonicalPath = await canonicalizeExistingPath(targetCanonicalPath, files);
  if (currentCanonicalPath !== undefined && currentCanonicalPath !== targetCanonicalPath) {
    throw new ReleaseNotesError(`${RETARGETED_PROMOTION_ERROR}: ${targetCanonicalPath}`);
  }
}

async function readCanonicalArtifactWithoutFollowingFinalSymlink(
  files: ReleaseFiles,
  path: string,
  expectedCanonicalPath?: string,
  beforeArtifactRead?: (path: string) => Promise<void>,
  beforeArtifactOpen?: (path: string) => Promise<void>,
): Promise<string> {
  const canonicalPath = expectedCanonicalPath ?? await canonicalizeExistingPath(path, files);
  if (canonicalPath === undefined) {
    throw new ReleaseNotesError(`${RETARGETED_ARTIFACT_ERROR}: ${path}`);
  }
  await beforeArtifactOpen?.(canonicalPath);
  const handle = await openReadableArtifact(files, canonicalPath, RETARGETED_ARTIFACT_ERROR);
  try {
    const openedArtifact = await handle.stat();
    const currentCanonicalPath = await canonicalizeExistingPath(path, files);
    if (currentCanonicalPath !== canonicalPath) {
      throw new ReleaseNotesError(`${RETARGETED_ARTIFACT_ERROR}: ${path}`);
    }
    const currentArtifact = await files.stat(canonicalPath);
    if (!isSameArtifact(openedArtifact, currentArtifact)) {
      throw new ReleaseNotesError(`${RETARGETED_ARTIFACT_ERROR}: ${path}`);
    }
    await beforeArtifactRead?.(canonicalPath);
    const content = await handle.readText();
    const postReadCanonicalPath = await canonicalizeExistingPath(path, files);
    if (postReadCanonicalPath !== canonicalPath) {
      throw new ReleaseNotesError(`${RETARGETED_ARTIFACT_ERROR}: ${path}`);
    }
    const postReadArtifact = await files.stat(canonicalPath);
    if (!isSameArtifact(openedArtifact, postReadArtifact)) {
      throw new ReleaseNotesError(`${RETARGETED_ARTIFACT_ERROR}: ${path}`);
    }
    return content;
  } finally {
    await handle.close();
  }
}

async function openReadableArtifact(
  files: ReleaseFiles,
  targetCanonicalPath: string,
  errorMessage: string,
): Promise<ReleaseFileHandle> {
  try {
    return await files.openForReading(targetCanonicalPath);
  } catch {
    throw new ReleaseNotesError(`${errorMessage}: ${targetCanonicalPath}`);
  }
}

function isSameArtifact(openedArtifact: ReleaseFileStats, currentArtifact: ReleaseFileStats): boolean {
  return isSameArtifactIdentity(openedArtifact, currentArtifact)
    && openedArtifact.size === currentArtifact.size
    && openedArtifact.mtimeMs === currentArtifact.mtimeMs
    && openedArtifact.ctimeMs === currentArtifact.ctimeMs;
}

function isSameArtifactIdentity(openedArtifact: ReleaseFileStats, currentArtifact: ReleaseFileStats): boolean {
  return openedArtifact.dev === currentArtifact.dev
    && openedArtifact.ino === currentArtifact.ino;
}

export async function canonicalizeExistingPath(path: string, files: ReleaseFiles): Promise<string | undefined> {
  try {
    return await files.realpath(path);
  } catch (error) {
    if (isMissingPathError(error)) {
      return undefined;
    }
    throw error;
  }
}

async function detectSymbolicLink(files: ReleaseFiles, path: string): Promise<boolean> {
  try {
    return (await files.lstat(path)).isSymbolicLink();
  } catch (error) {
    if (isMissingPathError(error)) {
      return false;
    }
    throw error;
  }
}

async function detectFile(files: ReleaseFiles, path: string): Promise<boolean> {
  try {
    return (await files.lstat(path)).isFile();
  } catch (error) {
    if (isMissingPathError(error)) {
      return false;
    }
    throw error;
  }
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error
    && "code" in error
    && (error.code === FILE_NOT_FOUND_ERROR_CODE || error.code === NOT_DIRECTORY_ERROR_CODE);
}

function isFileAlreadyExistsError(error: unknown): boolean {
  return error instanceof Error
    && "code" in error
    && error.code === FILE_ALREADY_EXISTS_ERROR_CODE;
}
