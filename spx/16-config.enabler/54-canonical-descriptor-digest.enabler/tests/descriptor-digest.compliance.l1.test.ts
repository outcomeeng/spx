import { webcrypto } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  CONFIG_FILE_FORMAT,
  type ConfigFileFormat,
  type DescriptorSectionDigest,
  digestDescriptorSection,
} from "@/config/index";
import { PATH_FILTER_CONFIG_FIELDS } from "@/config/primitives/path-filter";
import type { Config as ResolvedConfig, Result } from "@/config/types";
import { TESTING_CONFIG_FIELDS, TESTING_SECTION, testingConfigDescriptor } from "@/test/config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, withInMemoryConfig, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { WEB_CRYPTO_SHA256_ALGORITHM } from "@testing/harnesses/crypto";
import type { Config } from "@testing/harnesses/spec-tree/spec-tree";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

const sha256ByteLength = 32;

function expectDigest(value: unknown): DescriptorSectionDigest {
  const result = digestDescriptorSection(value, TESTING_SECTION);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function expectResolvedTestingSection(config: Result<ResolvedConfig>): unknown {
  expect(config.ok).toBe(true);
  if (!config.ok) {
    throw new Error(config.error);
  }
  return config.value[TESTING_SECTION];
}

async function digestOfFormat(format: ConfigFileFormat, config: Config): Promise<string> {
  const tree = createInMemoryFileTree();
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  await writeConfigFile(tree, productDir, config, format);
  const resolved = await resolveConfigInTree(tree)(productDir, [testingConfigDescriptor]);
  return expectDigest(expectResolvedTestingSection(resolved)).sha256;
}

function hexFromBytes(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

describe("descriptor section digest compliance", () => {
  it("hashes the UTF-8 bytes of canonical descriptor JSON with SHA-256", async () => {
    const filter = sampleConfigTestValue(CONFIG_TEST_GENERATOR.pathFilter());
    const digest = expectDigest({
      [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: filter,
    });
    const encoded = new TextEncoder().encode(digest.canonicalJson);
    const expected = await webcrypto.subtle.digest(WEB_CRYPTO_SHA256_ALGORITHM, encoded);

    expect(digest.sha256).toBe(hexFromBytes(expected));
    expect(digest.sha256).toHaveLength(expected.byteLength * 2);
    expect(expected).toHaveProperty("byteLength", sha256ByteLength);
  });

  it("changes the digest when the resolved descriptor section changes", () => {
    const firstMarker = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const secondMarker = sampleConfigTestValue(
      CONFIG_TEST_GENERATOR.key().filter((value) => value !== firstMarker),
    );
    const first = expectDigest({
      [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: { [PATH_FILTER_CONFIG_FIELDS.INCLUDE]: [firstMarker] },
    });
    const second = expectDigest({
      [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: { [PATH_FILTER_CONFIG_FIELDS.INCLUDE]: [secondMarker] },
    });

    expect(second.sha256).not.toBe(first.sha256);
  });

  it("computes digest from resolved descriptor defaults when the config section is absent", async () => {
    await withInMemoryConfig({}, async ({ resolveConfig }) => {
      const resolved = await resolveConfig([testingConfigDescriptor]);
      const digest = expectDigest(expectResolvedTestingSection(resolved));

      expect(digest).toEqual(expectDigest(testingConfigDescriptor.defaults));
    });
  });

  it("ignores raw config formatting and unrelated descriptor sections for equivalent resolved sections", async () => {
    const filter = sampleConfigTestValue(CONFIG_TEST_GENERATOR.pathFilter());
    const unrelatedSection = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const unrelatedField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const config: Config = {
      [TESTING_SECTION]: {
        [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: filter,
      },
    };
    const configWithUnrelatedSection: Config = {
      ...config,
      [unrelatedSection]: {
        [unrelatedField]: sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar()),
      },
    };
    const digests: string[] = [];

    await withInMemoryConfig(config, async ({ resolveConfig }) => {
      const resolved = await resolveConfig([testingConfigDescriptor]);
      digests.push(expectDigest(expectResolvedTestingSection(resolved)).sha256);
    });

    digests.push(
      await digestOfFormat(CONFIG_FILE_FORMAT.JSON, configWithUnrelatedSection),
      await digestOfFormat(CONFIG_FILE_FORMAT.TOML, configWithUnrelatedSection),
    );

    expect(digests).toEqual([digests[0], digests[0], digests[0]]);
  });
});
