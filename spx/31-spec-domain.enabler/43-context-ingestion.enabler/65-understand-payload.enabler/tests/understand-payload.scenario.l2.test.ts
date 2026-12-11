import { readdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  FOUNDATION_MANIFEST_FIELDS,
  FOUNDATION_SKILL_DIR_PLACEHOLDERS,
  METHODOLOGY_CODING_AGENT,
  METHODOLOGY_CODING_AGENTS,
} from "@/lib/methodology";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import {
  shippedFoundationCoreBody,
  shippedMethodologyVersion,
  shippedTreeRelativeDir,
} from "@testing/harnesses/methodology/shipped-tree";
import { observePackagedFoundation, type PackagedFoundation } from "@testing/harnesses/spec/packaged-foundation";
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

  it("packaged-agent-markers: delivers the Claude, the Claude, the Codex and the Claude bundle's core body, in that order", () => {
    const { coreBodies, markerRuns } = observed;
    const { CLAUDE, CODEX } = METHODOLOGY_CODING_AGENT;

    expect(coreBodies[CLAUDE]).not.toBe(coreBodies[CODEX]);
    for (const run of markerRuns) expect(run.exitCode, run.stderr).toBe(0);
    expect(markerRuns.map((run) => run.foundation)).toEqual(
      [CLAUDE, CLAUDE, CODEX, CLAUDE].map((agent) => coreBodies[agent]),
    );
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
      const templateAddress = new RegExp(String.raw`${addressPrefix}/[A-Za-z0-9._/-]+/${TEMPLATES}`, "g");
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
