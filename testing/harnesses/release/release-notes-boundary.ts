/**
 * Level-2 harness that generates release notes over a real temporary product directory, with the
 * production file operations and one controlled agent.
 *
 * @module testing/harnesses/release/release-notes-boundary
 */

import { readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { PRODUCT_RELEASE_FILES, RELEASE_FILE_TEXT_ENCODING } from "@/commands/release/release-files";
import { DEFAULT_CHANGELOG_PATH, resolveReleaseNotesPath } from "@/domains/release/release-notes";
import type { ReleaseNotesCompositionFixture } from "@testing/generators/release/release-notes";
import { RecordingWritingAgentRunner } from "@testing/harnesses/release/agent-runner";
import { composeReleaseNotesInEnv } from "@testing/harnesses/release/release-notes";
import {
  createReleaseNotesEnv,
  RELEASE_NOTES_OUTSIDE_TEMP_DIR_PREFIX,
  RELEASE_NOTES_TEMP_DIR_PREFIX,
  type ReleaseNotesEnv,
} from "@testing/harnesses/release/release-notes-env";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

function readText(path: string): Promise<string> {
  return readFile(path, RELEASE_FILE_TEXT_ENCODING);
}

async function composeInProduct(env: ReleaseNotesEnv, fixture: ReleaseNotesCompositionFixture): Promise<void> {
  await composeReleaseNotesInEnv(env, {
    releaseData: fixture.releaseData,
    config: {},
    agentRunner: new RecordingWritingAgentRunner(
      env.workingDirectory,
      resolveReleaseNotesPath(env.workingDirectory, {}),
      fixture.conformant,
      { ...PRODUCT_RELEASE_FILES, readText },
    ),
  });
}

/** The changelog a real product directory holds after generation. */
export function observeRealReleaseNotes(fixture: ReleaseNotesCompositionFixture): Promise<string> {
  return withTempDir(RELEASE_NOTES_TEMP_DIR_PREFIX, async (directory) => {
    const env = await createReleaseNotesEnv(PRODUCT_RELEASE_FILES, directory);
    await composeInProduct(env, fixture);
    return readText(join(env.workingDirectory, DEFAULT_CHANGELOG_PATH));
  });
}

export interface SymlinkedChangelogObservation {
  /** The error generation failed with; undefined when it succeeded. */
  readonly error: unknown;
  readonly linkedBefore: string;
  readonly linkedAfter: string;
}

/** Generates notes over a product whose changelog path is a symbolic link to a file outside it. */
export function observeRealSymlinkedChangelog(
  fixture: ReleaseNotesCompositionFixture,
  linkedBefore: string,
): Promise<SymlinkedChangelogObservation> {
  return withTempDir(
    RELEASE_NOTES_OUTSIDE_TEMP_DIR_PREFIX,
    (outsideDirectory) =>
      withTempDir(RELEASE_NOTES_TEMP_DIR_PREFIX, async (directory) => {
        const linkedPath = join(outsideDirectory, DEFAULT_CHANGELOG_PATH);
        const env = await createReleaseNotesEnv(PRODUCT_RELEASE_FILES, directory);
        await writeFile(linkedPath, linkedBefore);
        await symlink(linkedPath, join(env.workingDirectory, DEFAULT_CHANGELOG_PATH));
        const error = await composeInProduct(env, fixture).then(() => undefined, (caught: unknown) => caught);
        return { error, linkedBefore, linkedAfter: await readText(linkedPath) };
      }),
  );
}
