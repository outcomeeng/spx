import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createIgnoreSourceReader } from "@/lib/file-inclusion/ignore-source";
import {
  createScriptedWorktreeIgnoreSource,
  fileContent,
  ignoredPattern,
  readerConfig,
  trackedFilePath,
  untrackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

describe("Scenario L2: ignore-source reader against real git", () => {
  it("reports the same membership over scripted git answers and a temporary git worktree across all four override modes", async () => {
    await withGitWorktreeEnv(async (env) => {
      const tracked = trackedFilePath();
      const untracked = untrackedFilePath();
      const gitignored = ignoredPattern();
      const infoExcluded = ignoredPattern();
      const globalExcluded = ignoredPattern();
      const ignoreFileExcluded = ignoredPattern();
      const ignoreFile = ignoredPattern();
      const globalExcludesFile = join(env.productDir, ignoredPattern());

      await env.writeTracked(tracked, fileContent());
      await env.writeUntracked(untracked, fileContent());
      await env.writeGitignore(".", `${gitignored}\n`);
      await env.writeUntracked(gitignored, fileContent());
      await env.writeInfoExclude(`${infoExcluded}\n`);
      await env.writeUntracked(infoExcluded, fileContent());
      await env.configureGlobalExcludes(`${globalExcluded}\n`);
      await env.writeUntracked(globalExcluded, fileContent());
      await env.writeUntracked(ignoreFile, `${ignoreFileExcluded}\n`);
      await env.writeUntracked(ignoreFileExcluded, fileContent());

      const { deps } = createScriptedWorktreeIgnoreSource({
        productDir: env.productDir,
        tracked: [tracked],
        untracked: [untracked, ignoreFile],
        gitignored: [gitignored],
        infoExcluded: [infoExcluded],
        globalExcluded: [globalExcluded],
        ignoreFilePath: ignoreFile,
        ignoreFileExcluded: [ignoreFileExcluded],
        coreExcludesFile: globalExcludesFile,
      });

      const allPaths = [tracked, untracked, gitignored, infoExcluded, globalExcluded, ignoreFileExcluded];
      const configs = [
        readerConfig(),
        readerConfig({ noIgnore: true }),
        readerConfig({ noIgnoreVcs: true }),
        readerConfig({ ignoreFile }),
      ];

      for (const config of configs) {
        const scripted = createIgnoreSourceReader(env.productDir, config, deps);
        const real = createIgnoreSourceReader(env.productDir, config);
        for (const path of allPaths) {
          expect(real.isInIncludedSet(path)).toBe(scripted.isInIncludedSet(path));
        }
      }
    });
  });
});
