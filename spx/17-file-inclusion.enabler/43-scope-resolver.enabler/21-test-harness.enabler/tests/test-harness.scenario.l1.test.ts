import { describe, expect, it } from "vitest";

import { DEFAULT_IGNORE_SOURCE_OVERRIDES } from "@/lib/file-inclusion/ignore-source";
import { resolveScope } from "@/lib/file-inclusion/pipeline";
import {
  resolverConfig,
  scopeResolverFixture,
  writeInMemoryScopeResolverFixture,
} from "@testing/harnesses/file-inclusion/scope-resolver";

describe("scope-resolver test harness — scenarios", () => {
  it("writeInMemoryScopeResolverFixture materializes every curated exemplar path in the in-memory file tree", async () => {
    const fixture = scopeResolverFixture();
    const env = await writeInMemoryScopeResolverFixture(fixture);

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    const includedPaths = result.included.map((entry) => entry.path);
    expect(includedPaths).toContain(fixture.trackedFilePath);
    expect(includedPaths).toContain(fixture.domainExcludedPath);
    expect(includedPaths).toContain(fixture.domainIncludedPath);
  });
});
