import {
  GIT_TEST_EXECUTABLE,
  GIT_TEST_OUTPUT,
  GITHUB_ACTIONS_REPORTER_TRIGGER_KEY,
} from "@testing/harnesses/git-test-constants";
import { withGitEnv } from "@testing/harnesses/with-git-env";

export async function observeGitHarnessGithubActionsEnv(): Promise<string> {
  const priorValue = process.env[GITHUB_ACTIONS_REPORTER_TRIGGER_KEY];
  process.env[GITHUB_ACTIONS_REPORTER_TRIGGER_KEY] = priorValue ?? "intentional sentinel";

  try {
    let observed = "";
    await withGitEnv(async ({ exec }) => {
      const result = await exec([
        GIT_TEST_EXECUTABLE.NODE,
        "-e",
        `process.stdout.write(process.env[${JSON.stringify(GITHUB_ACTIONS_REPORTER_TRIGGER_KEY)}] ?? ${
          JSON.stringify(GIT_TEST_OUTPUT.MISSING_ENV_VALUE)
        })`,
      ]);
      observed = result.stdout;
    });
    return observed;
  } finally {
    if (priorValue === undefined) {
      delete process.env[GITHUB_ACTIONS_REPORTER_TRIGGER_KEY];
    } else {
      process.env[GITHUB_ACTIONS_REPORTER_TRIGGER_KEY] = priorValue;
    }
  }
}
