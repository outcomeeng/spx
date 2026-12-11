/**
 * Level-2 harness that runs `spx release docs sync` over a real temporary product directory, with
 * the command's own file and configuration boundaries and one controlled agent.
 *
 * @module testing/harnesses/release/documentation-sync-boundary
 */

import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { PRODUCT_RELEASE_FILES, RELEASE_FILE_TEXT_ENCODING } from "@/commands/release/release-files";
import { DEFAULT_CONFIG_FILENAME } from "@/config/index";
import type { DocumentationSyncScenario } from "@testing/generators/release/documentation";
import {
  captureError,
  ReleaseDataDrivenDocumentationAgent,
  runDocumentationSyncCliWith,
  serializeDocumentationConfig,
} from "@testing/harnesses/release/documentation-sync";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const PRODUCT_DIRECTORY_PREFIX = "spx-documentation-sync-";
const EXTERNAL_DIRECTORY_PREFIX = "spx-documentation-sync-external-";

export interface RealDocumentationSyncObservation {
  /** The error the command failed with; undefined when it succeeded. */
  readonly error: unknown;
  /** Each configured document's content after the run; a symbolic link reads as the file it names. */
  readonly documents: readonly { readonly path: string; readonly content: string }[];
}

function readText(path: string): Promise<string> {
  return readFile(path, RELEASE_FILE_TEXT_ENCODING);
}

function originalContent(scenario: DocumentationSyncScenario, path: string): string {
  const content = scenario.original[path];
  if (content === undefined) throw new Error(`No original documentation for ${path}`);
  return content;
}

async function observeInProduct(
  scenario: DocumentationSyncScenario,
  prepare: (productDir: string) => Promise<void>,
): Promise<RealDocumentationSyncObservation> {
  return withTempDir(PRODUCT_DIRECTORY_PREFIX, async (productDir) => {
    for (const path of scenario.paths) {
      await mkdir(dirname(join(productDir, path)), { recursive: true });
      await writeFile(join(productDir, path), originalContent(scenario, path));
    }
    await writeFile(join(productDir, DEFAULT_CONFIG_FILENAME), serializeDocumentationConfig(scenario.paths));
    await prepare(productDir);
    const error = await captureError(() =>
      runDocumentationSyncCliWith({
        productDir,
        releaseData: scenario.releaseData,
        agentRunner: new ReleaseDataDrivenDocumentationAgent({
          readText,
          writeText: PRODUCT_RELEASE_FILES.writeText,
        }),
        faithfulnessAuditor: async () => {},
      })
    );
    const documents = await Promise.all(
      scenario.paths.map(async (path) => ({ path, content: await readText(join(productDir, path)) })),
    );
    return { error, documents };
  });
}

/** Runs the command over the scenario's documents as regular files. */
export function observeRealDocumentationSync(
  scenario: DocumentationSyncScenario,
): Promise<RealDocumentationSyncObservation> {
  return observeInProduct(scenario, async () => {});
}

/** Runs the command after the last configured document became a symbolic link to a file outside the product. */
export function observeRealSymlinkedDocument(
  scenario: DocumentationSyncScenario,
): Promise<RealDocumentationSyncObservation> {
  const linkedPath = scenario.paths.at(-1);
  if (linkedPath === undefined) throw new Error("The documentation scenario configures no document");
  return withTempDir(EXTERNAL_DIRECTORY_PREFIX, (externalDir) =>
    observeInProduct(scenario, async (productDir) => {
      const externalPath = join(externalDir, DEFAULT_CONFIG_FILENAME);
      await writeFile(externalPath, originalContent(scenario, linkedPath));
      await rm(join(productDir, linkedPath));
      await symlink(externalPath, join(productDir, linkedPath));
    }));
}
