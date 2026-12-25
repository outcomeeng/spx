import { describe, expect, it } from "vitest";

import { computeReleaseData } from "@/domains/release/release-data";
import { sampleReleaseContextScenario } from "@testing/generators/release/product-context";
import { RELEASE_TEST_GENERATOR, sampleReleaseTestValue } from "@testing/generators/release/release";
import { createReleaseHistory } from "@testing/harnesses/release/release-history";

it("retains a decision commit's multiline explanation", async () => {
  const history = createReleaseHistory();
  const { product, subject, body } = sampleReleaseContextScenario();
  history.commit({ subject, body, paths: [product.path] });
  const data = await computeReleaseData({
    productDir: history.productDir,
    packageVersion: sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver()),
    deps: history.git(),
  });
  expect(data.commits).toHaveLength(1);
  expect(data.commits[0]).toMatchObject({ subject, body });
});

describe("computeReleaseData — release contents derive from git history", () => {
  it("carries the full commit identity of the release endpoint", async () => {
    const history = createReleaseHistory();
    const [commit] = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.commitSequence(1));
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());
    const expected = history.commit({ subject: commit.subject, paths: [commit.path] });

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.releaseRef).toBe(expected);
  });

  it("carries the package version it was computed with, so downstream children read one version", async () => {
    const history = createReleaseHistory();
    const commits = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.fullHistoryCommits),
    );
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    for (const commit of commits) {
      history.commit({ subject: commit.subject, paths: [commit.path] });
    }

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.version).toBe(packageVersion);
  });

  it("lists the commits between the most recent release tag preceding the release and HEAD", async () => {
    const history = createReleaseHistory();
    const [oldest, recent, ...rest] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.commitsAfterTag + 2),
    );
    const { earlier: oldestTag, later: recentTag } = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.releaseTagPair(),
    );
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: oldest.subject, paths: [oldest.path] });
    history.tag(oldestTag);
    history.commit({ subject: recent.subject, paths: [recent.path] });
    history.tag(recentTag);
    for (const commit of rest) {
      history.commit({ subject: commit.subject, paths: [commit.path] });
    }

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    const subjects = data.commits.map((commit) => commit.subject);
    expect(data.previousTag).toBe(recentTag);
    expect(subjects).toEqual(expect.arrayContaining(rest.map((commit) => commit.subject)));
    expect(subjects).not.toContain(oldest.subject);
    expect(subjects).not.toContain(recent.subject);
    expect(data.commits).toHaveLength(rest.length);
  });

  it("anchors on the prior release tag when the release commit is itself tagged, so the release is not empty", async () => {
    const history = createReleaseHistory();
    const [base, head] = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.commitSequence(2));
    const { earlier, later } = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.releaseTagPair());
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(earlier);
    history.commit({ subject: head.subject, paths: [head.path] });
    history.tag(later);

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.previousTag).toBe(earlier);
    expect(data.commits.map((commit) => commit.subject)).toEqual([head.subject]);
  });

  it("anchors on the prior release tag when the release commit carries multiple release tags", async () => {
    const history = createReleaseHistory();
    const [base, head] = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.commitSequence(2));
    const [prior, headTagA, headTagB] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.distinctReleaseTags(3),
    );
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(prior);
    history.commit({ subject: head.subject, paths: [head.path] });
    history.tag(headTagA);
    history.tag(headTagB);

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.previousTag).toBe(prior);
    expect(data.commits.map((commit) => commit.subject)).toEqual([head.subject]);
  });

  it("ends release contents at an explicit tagged release ref", async () => {
    const history = createReleaseHistory();
    const [base, release, later] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.releaseNotesCommits),
    );
    const { earlier, later: releaseTag } = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.releaseTagPair(),
    );
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(earlier);
    const releaseSha = history.commit({ subject: release.subject, paths: [release.path] });
    history.tag(releaseTag);
    history.commit({ subject: later.subject, paths: [later.path] });

    const data = await computeReleaseData({
      productDir: history.productDir,
      packageVersion,
      releaseRef: releaseTag,
      deps: history.git(),
    });

    expect(data.previousTag).toBe(earlier);
    expect(data.releaseRef).toBe(releaseSha);
    expect(data.commits.map((commit) => commit.subject)).toEqual([release.subject]);
    expect(data.changedPaths).toEqual([release.path]);
  });

  it("reports the full commit history as the release contents when no previous release tag exists", async () => {
    const history = createReleaseHistory();
    const commits = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.fullHistoryCommits),
    );
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    for (const commit of commits) {
      history.commit({ subject: commit.subject, paths: [commit.path] });
    }

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.previousTag).toBeNull();
    expect(data.commits.map((commit) => commit.subject)).toEqual(
      expect.arrayContaining(commits.map((commit) => commit.subject)),
    );
    expect(data.commits).toHaveLength(commits.length);
    expect(data.changedPaths).toEqual(expect.arrayContaining(commits.map((commit) => commit.path)));
    expect(data.changedPaths).toHaveLength(commits.length);
  });

  it("lists exactly the paths the commits since the previous release tag touch", async () => {
    const history = createReleaseHistory();
    const [base, ...rest] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.commitsAfterTag + 1),
    );
    const tag = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.releaseTag());
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(tag);
    for (const commit of rest) {
      history.commit({ subject: commit.subject, paths: [commit.path] });
    }

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.changedPaths).toEqual(expect.arrayContaining(rest.map((commit) => commit.path)));
    expect(data.changedPaths).not.toContain(base.path);
    expect(data.changedPaths).toHaveLength(rest.length);
  });

  it("includes a path introduced by a merge commit beyond either parent", async () => {
    const history = createReleaseHistory();
    const [base, branch, mergeOnly] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.releaseNotesCommits),
    );
    const tag = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.releaseTag());
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(tag);
    history.commit({ subject: branch.subject, paths: [branch.path] });
    history.commit({ subject: mergeOnly.subject, paths: [branch.path, mergeOnly.path] });

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.changedPaths).toContain(mergeOnly.path);
  });

  it("reports a path changed by more than one commit since the tag only once", async () => {
    const history = createReleaseHistory();
    const [base, second, third] = sampleReleaseTestValue(
      RELEASE_TEST_GENERATOR.commitSequence(RELEASE_TEST_GENERATOR.counts.commitsAfterTag + 1),
    );
    const tag = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.releaseTag());
    const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());

    history.commit({ subject: base.subject, paths: [base.path] });
    history.tag(tag);
    history.commit({ subject: second.subject, paths: [base.path] });
    history.commit({ subject: third.subject, paths: [base.path] });

    const data = await computeReleaseData({ productDir: history.productDir, packageVersion, deps: history.git() });

    expect(data.changedPaths).toEqual([base.path]);
  });
});
