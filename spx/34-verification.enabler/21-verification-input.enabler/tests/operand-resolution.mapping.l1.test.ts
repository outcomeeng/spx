import { describe, expect, it } from "vitest";

import { OPERAND_SPELLING, VERIFICATION_INPUT_REJECTION } from "@/lib/verification-input";
import {
  operandForSpelling,
  sampleVerificationInputValue,
  VERIFICATION_INPUT_TEST_GENERATOR,
} from "@testing/generators/verification-input";
import { createInMemoryVerificationInputEnv } from "@testing/harnesses/verification-input/in-memory";

describe("verification input operand resolution", () => {
  it.each(Object.values(OPERAND_SPELLING))(
    "resolves the %s spelling of a file to its one canonical identity through its own candidate source",
    async (spelling) => {
      const relativePath = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.nestedProductRelativePath());

      const env = createInMemoryVerificationInputEnv();
      await env.writeFile(relativePath, relativePath);
      const { operand, invocationDir, listedByGit } = operandForSpelling(
        spelling,
        { root: env.root, elsewhere: env.outsideDir },
        relativePath,
      );
      if (!listedByGit) await env.ignore(relativePath);

      const result = await env.inspect(operand, invocationDir);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.path).toBe(relativePath);
    },
  );
  it.each(Object.values(OPERAND_SPELLING))(
    "keeps a file inside the root whose first path component begins with two dots when spelled by %s",
    async (spelling) => {
      const relativePath = sampleVerificationInputValue(
        VERIFICATION_INPUT_TEST_GENERATOR.leadingDotsProductRelativePath(true),
      );

      const env = createInMemoryVerificationInputEnv();
      await env.writeFile(relativePath, relativePath);
      const { operand, invocationDir, listedByGit } = operandForSpelling(
        spelling,
        { root: env.root, elsewhere: env.outsideDir },
        relativePath,
      );
      if (!listedByGit) await env.ignore(relativePath);

      const result = await env.inspect(operand, invocationDir);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.path).toBe(relativePath);
    },
  );

  it.each([
    OPERAND_SPELLING.ABSOLUTE,
    OPERAND_SPELLING.FROM_INVOCATION_DIRECTORY,
    OPERAND_SPELLING.FROM_WORKTREE_ROOT,
  ])(
    "keeps a file named with two leading dots directly under the root when spelled by %s",
    async (spelling) => {
      const relativePath = sampleVerificationInputValue(
        VERIFICATION_INPUT_TEST_GENERATOR.leadingDotsProductRelativePath(false),
      );

      const env = createInMemoryVerificationInputEnv();
      await env.writeFile(relativePath, relativePath);
      const { operand, invocationDir, listedByGit } = operandForSpelling(
        spelling,
        { root: env.root, elsewhere: env.outsideDir },
        relativePath,
      );
      if (!listedByGit) await env.ignore(relativePath);

      const result = await env.inspect(operand, invocationDir);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.path).toBe(relativePath);
    },
  );

  it("collapses the candidates every source yields for one file to its one identity", async () => {
    const relativePath = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.nestedProductRelativePath());

    const env = createInMemoryVerificationInputEnv();
    await env.writeFile(relativePath, relativePath);

    const result = await env.inspect(relativePath);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.path).toBe(relativePath);
  });

  it("discards a candidate outside the worktree root and accepts the one identity inside it", async () => {
    const relativePath = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.nestedProductRelativePath());
    const name = relativePath.split("/").at(-1) ?? relativePath;

    const env = createInMemoryVerificationInputEnv();
    await env.writeFile(relativePath, relativePath);
    await env.writeOutside(name, name);

    const result = await env.inspect(name, env.outsideDir);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.path).toBe(relativePath);
  });

  it("resolves a symbolic link inside the worktree root to the identity of the file it names", async () => {
    const scenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.rejectionScenario());
    const targetPath = `${scenario.firstDirectory}/${scenario.name}`;
    const linkPath = `${scenario.secondDirectory}/${scenario.name}`;

    const env = createInMemoryVerificationInputEnv();
    const target = await env.writeFile(targetPath, scenario.name);
    await env.symlink(target, linkPath);

    const result = await env.inspect(linkPath);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.path).toBe(targetPath);
  });

  it("matches a suffix only on complete path components", async () => {
    const relativePath = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.nestedProductRelativePath());
    const name = relativePath.split("/").at(-1) ?? relativePath;

    const env = createInMemoryVerificationInputEnv();
    await env.writeFile(relativePath, relativePath);

    const result = await env.inspect(name.slice(1));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostic.reason).toBe(VERIFICATION_INPUT_REJECTION.UNRESOLVED);
  });

  it("matches no suffix over a file git does not list", async () => {
    const relativePath = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.nestedProductRelativePath());

    const env = createInMemoryVerificationInputEnv();
    await env.writeFile(relativePath, relativePath);
    await env.ignore(relativePath);

    const result = await env.inspect(relativePath.split("/").slice(1).join("/"));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostic.reason).toBe(VERIFICATION_INPUT_REJECTION.UNRESOLVED);
  });
});
