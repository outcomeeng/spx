import type { ScopeResolverFixture } from "@testing/harnesses/file-inclusion/scope-resolver";
import type { GitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

export async function writeScopeResolverFixture(
  env: GitWorktreeEnv,
  fixture: ScopeResolverFixture,
): Promise<void> {
  await env.writeTracked(fixture.trackedFilePath, fixture.fileContent);
  await env.writeTracked(fixture.domainExcludedPath, fixture.fileContent);
  await env.writeTracked(fixture.domainIncludedPath, fixture.fileContent);
  await env.writeUntracked(fixture.untrackedFilePath, fixture.fileContent);
  await env.writeUntracked(fixture.domainIncludeMissPath, fixture.fileContent);
  await env.writeGitignore(".", `${fixture.ignoredPattern}\n`);
  await env.writeUntracked(fixture.ignoredFilePath, fixture.fileContent);
}
