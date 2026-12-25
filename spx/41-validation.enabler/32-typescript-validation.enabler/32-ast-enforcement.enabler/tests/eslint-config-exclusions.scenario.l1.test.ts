import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readTypeScriptExcludeGlobs, type ReadTypeScriptExcludeGlobsDeps } from "@/validation/eslint-config-exclusions";
import { validationTypeScriptExclusionsScenario } from "@testing/generators/validation/ast-enforcement";
import { lintPolicyDebtCases } from "@testing/generators/validation/lint-policy";
import { IN_MEMORY_VALIDATION_PRODUCT_DIR } from "@testing/harnesses/validation/cli-in-memory";
import { observeTestOwnedConstantDebtAddition } from "@testing/harnesses/validation/lint-policy";

function createInMemoryExcludeDeps(
  files: ReadonlyMap<string, string>,
  packageResolutions: ReadonlyMap<string, string> = new Map(),
): ReadTypeScriptExcludeGlobsDeps {
  return {
    cwd: () => IN_MEMORY_VALIDATION_PRODUCT_DIR,
    readFileSync: (path) => {
      const content = files.get(path);
      if (content === undefined) {
        throw new Error(`missing-tsconfig-entry:${path}`);
      }
      return content;
    },
    resolvePackageConfig: (_fromConfigFile, specifier) => {
      const resolved = packageResolutions.get(specifier);
      if (resolved === undefined) {
        throw new Error(`Cannot resolve package config: ${specifier}`);
      }
      return resolved;
    },
  };
}

describe("TypeScript config exclusions for ESLint", () => {
  it("fails loudly when the configured TypeScript config cannot be read", () => {
    const testCase = validationTypeScriptExclusionsScenario();
    const deps = createInMemoryExcludeDeps(new Map());

    expect(() => readTypeScriptExcludeGlobs(testCase.missingConfigFile, deps)).toThrow(testCase.missingConfigFile);
  });

  it("reads exclusions through relative TypeScript config extends", () => {
    const testCase = validationTypeScriptExclusionsScenario();
    const basePath = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, testCase.baseConfigFile);
    const childPath = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, testCase.childConfigFile);
    const deps = createInMemoryExcludeDeps(
      new Map([
        [basePath, JSON.stringify(testCase.baseConfig)],
        [childPath, JSON.stringify(testCase.childConfig)],
      ]),
    );

    expect(readTypeScriptExcludeGlobs(childPath, deps)).toEqual(
      expect.arrayContaining([...testCase.expectedGlobs]),
    );
  });

  it("reads exclusions through package TypeScript config extends", () => {
    const testCase = validationTypeScriptExclusionsScenario();
    const packageConfigPath = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, testCase.packageConfigFile);
    const childPath = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, testCase.childConfigFile);
    const deps = createInMemoryExcludeDeps(
      new Map([
        [packageConfigPath, JSON.stringify(testCase.packageConfig)],
        [childPath, JSON.stringify(testCase.packageChildConfig)],
      ]),
      new Map([[testCase.packageChildConfig.extends, packageConfigPath]]),
    );

    expect(readTypeScriptExcludeGlobs(childPath, deps)).toEqual(
      expect.arrayContaining([...testCase.expectedPackageGlobs]),
    );
  });
});

describe("test-owned-constant lint-policy debt ratchet", () => {
  for (const debtCase of lintPolicyDebtCases()) {
    it(`rejects added test-owned-constant debt absent from baseline ${debtCase.title}`, async () => {
      const result = await observeTestOwnedConstantDebtAddition(debtCase);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(debtCase.addedDebtPath);
      }
    });
  }
});
