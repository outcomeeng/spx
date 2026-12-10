import { describe, expect, it } from "vitest";

import { observeExplicitGitEnvironment } from "@testing/harnesses/git-command-observations";

describe("git command test harness over real repositories", () => {
  it("runs each git command in the repository it runs in, whatever repository the environment names", async () => {
    const observed = await observeExplicitGitEnvironment();

    expect(observed.repositoryRead).toBe(observed.repository);
    expect(observed.repositoryValue).toBe(observed.writtenValue);
    expect(observed.otherRepositoryConfig).not.toContain(observed.writtenValue);
  });
});
