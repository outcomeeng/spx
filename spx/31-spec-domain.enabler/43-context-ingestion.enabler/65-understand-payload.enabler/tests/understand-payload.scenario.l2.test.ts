import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  defaultMethodologyTreeFileSystem,
  formatFoundationManifestUnreadableError,
  FOUNDATION_MANIFEST_FIELDS,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  FOUNDATION_MANIFEST_SCHEMA_VERSION,
  FOUNDATION_SKILL_DIR_PLACEHOLDERS,
  METHODOLOGY_CODING_AGENT,
  METHODOLOGY_CODING_AGENTS,
  resolveFoundationManifest,
} from "@/lib/methodology";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { SPEC_CONTEXT_ESCAPE_TARGET_FILENAME } from "@testing/generators/spec-tree/rich-context";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import {
  shippedFoundationCoreBody,
  shippedMethodologyVersion,
  shippedTreeRelativeDir,
} from "@testing/harnesses/methodology/shipped-tree";
import { observePackagedFoundation, type PackagedFoundation } from "@testing/harnesses/spec/packaged-foundation";
import { withTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("spec context understand payload through the packaged executable", () => {
  let observed: PackagedFoundation;

  beforeAll(async () => {
    observed = await observePackagedFoundation();
  }, VITEST_TEST_TIMEOUT);

  it("sources the foundation from spx's own shipped tree with zero outbound network attempts", () => {
    const { named, coreBodies } = observed;

    expect(named.exitCode, named.stderr).toBe(0);
    expect(named.networkAttempts).toEqual([]);
    expect(named.foundation).toBe(coreBodies[METHODOLOGY_CODING_AGENT.CLAUDE]);
  });

  it("packaged-agent-marker-boundary: delivers the Codex bundle's core body through the process boundary when CODEX_THREAD_ID is set", () => {
    const { coreBodies, codexMarker } = observed;
    const { CLAUDE, CODEX } = METHODOLOGY_CODING_AGENT;

    expect(coreBodies[CLAUDE]).not.toBe(coreBodies[CODEX]);
    expect(codexMarker.exitCode, codexMarker.stderr).toBe(0);
    expect(codexMarker.foundation).toBe(coreBodies[CODEX]);
  });
});

describe("spec context understand payload of the shipped bundle", () => {
  it("delivers a shipped core whose every named reference addresses a shipped resource and which carries no skill-directory placeholder", async () => {
    const { line } = await shippedMethodologyVersion();
    for (const codingAgent of METHODOLOGY_CODING_AGENTS) {
      const body = await shippedFoundationCoreBody(line, codingAgent);
      for (const placeholder of FOUNDATION_SKILL_DIR_PLACEHOLDERS) {
        expect(body.includes(placeholder), `${codingAgent} ${placeholder}`).toBe(false);
      }
      // Every reference resolves against the package root the framed core path
      // is relative to: the bundle address names the shipped tree, and the
      // reference path follows the skill directory the placeholders stood for.
      const addressPrefix = shippedTreeRelativeDir(line, codingAgent).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
      const { REFERENCES, TEMPLATES } = FOUNDATION_MANIFEST_FIELDS;
      const referenceAddress = new RegExp(
        String.raw`${addressPrefix}/[A-Za-z0-9._/-]+/${REFERENCES}/[A-Za-z0-9._-]+\.md`,
        "g",
      );
      const templateAddress = new RegExp(`${addressPrefix}/[A-Za-z0-9._/-]+/${TEMPLATES}`, "g");
      const templateRoots = [...new Set(body.match(templateAddress) ?? [])];
      expect(templateRoots.length, codingAgent).toBeGreaterThan(0);
      for (const templateRoot of templateRoots) {
        expect((await readdir(join(PRODUCT_ROOT, ...templateRoot.split(posix.sep)))).length, templateRoot)
          .toBeGreaterThan(0);
      }
      const named = [...new Set(body.match(referenceAddress) ?? [])];
      expect(named.length, codingAgent).toBeGreaterThan(0);
      for (const reference of named) {
        expect((await readFile(join(PRODUCT_ROOT, ...reference.split(posix.sep)))).length, reference).toBeGreaterThan(
          0,
        );
      }
    }
  });
});

describe("spec context manifest containment on the real file system", () => {
  it("refuses a manifest whose real symbolic link escapes the tree through defaultMethodologyTreeFileSystem and reads one that stays inside", async () => {
    const manifestTopSegment = FOUNDATION_MANIFEST_RELATIVE_PATH.split(posix.sep)[0];
    const segment = sampleGeneratedValue(arbitraryPathSegment().filter((part) => part !== manifestTopSegment));
    const manifestText = JSON.stringify({
      [FOUNDATION_MANIFEST_FIELDS.SCHEMA_VERSION]: FOUNDATION_MANIFEST_SCHEMA_VERSION,
      [FOUNDATION_MANIFEST_FIELDS.CORE]: segment,
      [FOUNDATION_MANIFEST_FIELDS.REFERENCES]: [],
      [FOUNDATION_MANIFEST_FIELDS.TEMPLATES]: [],
      [FOUNDATION_MANIFEST_FIELDS.EXAMPLES]: [],
    });
    await withTempDir(segment, async (rootDir) => {
      const escapingTreeDir = join(rootDir, segment);
      const escapingManifestPath = join(escapingTreeDir, FOUNDATION_MANIFEST_RELATIVE_PATH);
      const outsideDir = `${escapingTreeDir}-${segment}`;
      const escapeTarget = join(outsideDir, SPEC_CONTEXT_ESCAPE_TARGET_FILENAME);
      await mkdir(dirname(escapingManifestPath), { recursive: true });
      await mkdir(outsideDir, { recursive: true });
      await writeFile(escapeTarget, manifestText);
      await symlink(escapeTarget, escapingManifestPath);

      expect(await resolveFoundationManifest(escapingTreeDir, defaultMethodologyTreeFileSystem)).toEqual({
        ok: false,
        error: formatFoundationManifestUnreadableError(escapingManifestPath),
      });

      const containedTreeDir = join(outsideDir, segment);
      const containedManifestPath = join(containedTreeDir, FOUNDATION_MANIFEST_RELATIVE_PATH);
      const insideTarget = join(containedTreeDir, segment);
      await mkdir(dirname(containedManifestPath), { recursive: true });
      await writeFile(insideTarget, manifestText);
      await symlink(insideTarget, containedManifestPath);

      expect(await resolveFoundationManifest(containedTreeDir, defaultMethodologyTreeFileSystem)).toEqual({
        ok: true,
        value: {
          treeDir: containedTreeDir,
          manifestPath: containedManifestPath,
          manifest: {
            schemaVersion: FOUNDATION_MANIFEST_SCHEMA_VERSION,
            core: segment,
            references: [],
            templates: [],
            examples: [],
          },
        },
      });
    });
  });
});
