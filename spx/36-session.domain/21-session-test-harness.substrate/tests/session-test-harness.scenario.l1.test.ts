import { isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG } from "@/config/defaults";
import { SESSION_FILE_EXTENSION } from "@/domains/session/archive";
import { parseSessionMetadata } from "@/domains/session/list";
import { DEFAULT_PRIORITY, SESSION_FRONT_MATTER, SESSION_PRIORITY, SESSION_STATUSES } from "@/domains/session/types";
import { sampleDistinctSessionIds, sampleSessionContent, sampleSessionId } from "@testing/generators/session/session";
import { createInMemorySessionHarness, DEFAULT_GIT_DEPS_BRANCH } from "@testing/harnesses/session/harness";
import { parseFrontMatter } from "@testing/harnesses/session/session-store";

const { statusDirs } = DEFAULT_CONFIG.sessions;
const [sessionWithMetadataId, sessionWithDefaultPriorityId, sessionWithDefaultGitRefId] = sampleDistinctSessionIds(3);

describe("writeSession", () => {
  it("GIVEN a harness WHEN writeSession is called THEN a markdown file with YAML front matter is in the status subdirectory", async () => {
    const harness = await createInMemorySessionHarness();
    const status = SESSION_STATUSES[0];
    const goal = "Exercise the harness";
    const nextStep = "Read the generated file";

    const path = await harness.writeSession(status, sessionWithMetadataId, {
      priority: SESSION_PRIORITY.HIGH,
      goal,
      next_step: nextStep,
    });

    expect(path).toBe(join(harness.statusDir(status), `${sessionWithMetadataId}${SESSION_FILE_EXTENSION}`));
    const metadata = parseSessionMetadata(await harness.readSession(status, sessionWithMetadataId));
    expect(metadata.priority).toBe(SESSION_PRIORITY.HIGH);
    expect(metadata.goal).toBe(goal);
    expect(metadata.next_step).toBe(nextStep);
  });

  it("GIVEN no metadata overrides WHEN writeSession is called THEN file has default priority", async () => {
    const harness = await createInMemorySessionHarness();
    const status = SESSION_STATUSES[1];

    await harness.writeSession(status, sessionWithDefaultPriorityId);

    const metadata = parseSessionMetadata(await harness.readSession(status, sessionWithDefaultPriorityId));
    expect(metadata.priority).toBe(DEFAULT_PRIORITY);
  });

  it("GIVEN no git_ref override WHEN writeSession is called THEN raw frontmatter stores the default git ref", async () => {
    const harness = await createInMemorySessionHarness();
    const status = SESSION_STATUSES[0];

    await harness.writeSession(status, sessionWithDefaultGitRefId);

    const frontMatter = parseFrontMatter(await harness.readSession(status, sessionWithDefaultGitRefId));
    expect(frontMatter).toHaveProperty(SESSION_FRONT_MATTER.GIT_REF, DEFAULT_GIT_DEPS_BRANCH);
  });
});

describe("statusDir", () => {
  it("GIVEN a harness WHEN statusDir called for every SESSION_STATUS THEN returns absolute paths", async () => {
    const harness = await createInMemorySessionHarness();
    for (const status of SESSION_STATUSES) expect(isAbsolute(harness.statusDir(status))).toBe(true);
  });

  it("GIVEN a harness WHEN created THEN its status subdirectories are the names DEFAULT_CONFIG.sessions.statusDirs holds", async () => {
    const harness = await createInMemorySessionHarness();
    expect(new Set(await harness.fs.readdir(harness.sessionsDir))).toEqual(
      new Set(SESSION_STATUSES.map((status) => statusDirs[status])),
    );
    for (const status of SESSION_STATUSES) {
      expect(harness.statusDir(status)).toBe(join(harness.sessionsDir, statusDirs[status]));
    }
  });
});

describe("writeRawSession", () => {
  it("GIVEN raw content WHEN writeRawSession is called THEN the file contains exactly that content", async () => {
    const harness = await createInMemorySessionHarness();
    const status = SESSION_STATUSES[0];
    const id = sampleSessionId();
    const content = sampleSessionContent();

    await harness.writeRawSession(status, id, content);

    expect(await harness.readSession(status, id)).toBe(content);
  });
});
