import { realpathSync } from "node:fs";
import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { detectWorktreeProductRoot } from "@/lib/git/root";
import { CLI_PATH, PRODUCT_ROOT } from "@testing/harnesses/constants";

describe("CLI subprocess test harness at the real boundary", () => {
  it("agrees with git on the worktree root and places the packaged executable under it", async () => {
    // Git locates the root from this test file's own directory, independently of the path the harness resolves.
    const located = await detectWorktreeProductRoot(dirname(fileURLToPath(import.meta.url)));

    expect(located.isGitRepo).toBe(true);
    expect(realpathSync(PRODUCT_ROOT)).toBe(realpathSync(located.productDir));
    expect(relative(PRODUCT_ROOT, CLI_PATH)).toMatch(/^bin\/spx\.js$/u);
  });
});
