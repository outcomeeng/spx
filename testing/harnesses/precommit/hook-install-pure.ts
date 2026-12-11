import { join } from "node:path";
import { expect } from "vitest";

import {
  configuredHookNames,
  EXECUTABLE_HOOK_MODE,
  GIT_COMMAND,
  GIT_DIRECTORY_NAME,
  GIT_HOOK_NAMES,
  GIT_HOOKS_DIRECTORY_NAME,
  GIT_HOOKS_PATH_ARGS,
  type GitHookName,
  installPortableLefthookHooks,
  isPortableLefthookShim,
  LEFTHOOK_CONFIG_FILE,
  LEFTHOOK_INSTALL_ARGS,
  LEFTHOOK_INSTALL_COMMAND,
  PORTABLE_HOOK_MARKER,
  PORTABLE_HOOK_TOKENS,
  type PortableHookInstallDeps,
  renderPortableLefthookHook,
} from "@/lib/precommit/install-hooks";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

const executableModeMask = 0o111;
const yamlCommandStub = "commands: {}";
const unknownLefthookSection = "not-a-git-hook";
const handwrittenHookContent = "#!/bin/sh\ncustom-hook \"$@\"\n";

function sampleHookNames(): readonly [GitHookName, GitHookName] {
  return [GIT_HOOK_NAMES[0], GIT_HOOK_NAMES[1]];
}

function renderHookConfig(hookNames: readonly GitHookName[]): string {
  return [
    ...hookNames.map((hookName) => `${hookName}:\n  ${yamlCommandStub}`),
    `${unknownLefthookSection}:\n  ${yamlCommandStub}`,
  ].join("\n");
}

function formatCommand(command: string, args: readonly string[]): string {
  return [command, ...args].join(" ");
}

export function assertConfiguredHookNameParsing(): void {
  expect(configuredHookNames(renderHookConfig(sampleHookNames()))).toEqual(sampleHookNames());
}

export function assertRenderedHookUsesWorktreeResolution(): void {
  const [hookName] = sampleHookNames();
  const hookContent = renderPortableLefthookHook(hookName);
  const worktreeBinaryIndex = hookContent.indexOf(PORTABLE_HOOK_TOKENS.WORKTREE_BINARY);
  const pathBinaryIndex = hookContent.indexOf("command -v lefthook");

  expect(hookContent).toContain(`hook_name="${hookName}"`);
  expect(hookContent).toContain(PORTABLE_HOOK_TOKENS.WORKTREE_RESOLUTION);
  expect(hookContent).toContain(PORTABLE_HOOK_TOKENS.WORKTREE_BINARY);
  expect(worktreeBinaryIndex).toBeGreaterThan(-1);
  expect(pathBinaryIndex).toBeGreaterThan(-1);
  expect(worktreeBinaryIndex).toBeLessThan(pathBinaryIndex);
  expect(hookContent).not.toContain(PORTABLE_HOOK_TOKENS.ABSOLUTE_PNPM_STORE_FRAGMENT);
}

export function assertRenderedHookHonorsExplicitOverrideFirst(): void {
  const [hookName] = sampleHookNames();
  const hookContent = renderPortableLefthookHook(hookName);
  const explicitOverrideIndex = hookContent.indexOf("LEFTHOOK_BIN");
  const worktreeBinaryIndex = hookContent.indexOf(PORTABLE_HOOK_TOKENS.WORKTREE_BINARY);

  expect(explicitOverrideIndex).toBeGreaterThan(-1);
  expect(worktreeBinaryIndex).toBeGreaterThan(-1);
  expect(explicitOverrideIndex).toBeLessThan(worktreeBinaryIndex);
}

export function assertRenderedHookProvisionsWithFrozenInstall(): void {
  const [hookName] = sampleHookNames();
  const hookContent = renderPortableLefthookHook(hookName);

  expect(hookContent).toContain(PORTABLE_HOOK_TOKENS.FROZEN_INSTALL);
  expect(hookContent).toContain(PORTABLE_HOOK_TOKENS.NON_INTERACTIVE_ENV);
  expect(hookContent).not.toContain(PORTABLE_HOOK_TOKENS.PNPM_EXEC_DELEGATION);
  expect(hookContent).toContain(PORTABLE_HOOK_TOKENS.FALLBACK_WORKTREE_RUN);
}

export function assertPortableShimMarkerRecognition(): void {
  const [hookName] = sampleHookNames();
  const currentShim = renderPortableLefthookHook(hookName);
  const priorTemplateShim = currentShim.replace(
    PORTABLE_HOOK_TOKENS.FROZEN_INSTALL,
    PORTABLE_HOOK_TOKENS.PNPM_EXEC_DELEGATION,
  );

  expect(currentShim).toContain(PORTABLE_HOOK_MARKER);
  expect(priorTemplateShim).not.toBe(currentShim);
  expect(isPortableLefthookShim(currentShim)).toBe(true);
  expect(isPortableLefthookShim(priorTemplateShim)).toBe(true);
  expect(isPortableLefthookShim(handwrittenHookContent)).toBe(false);
}

export async function assertPortableHookInstallWritesExecutableShims(): Promise<void> {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const fs = createInMemoryStateStoreFileSystem();
  const hookNames = sampleHookNames();
  const hooksDir = join(productDir, GIT_DIRECTORY_NAME, GIT_HOOKS_DIRECTORY_NAME);
  const commands: string[] = [];
  const modes = new Map<string, number>();

  await fs.mkdir(productDir, { recursive: true });
  await fs.writeFile(join(productDir, LEFTHOOK_CONFIG_FILE), renderHookConfig(hookNames));

  const deps: PortableHookInstallDeps = {
    run: async (command, args) => {
      commands.push([command, ...args].join(" "));
      return command === GIT_COMMAND ? hooksDir : "";
    },
    readFile: (path) => fs.readFile(path, STATE_STORE_TEXT_ENCODING),
    writeFile: (path, content) => fs.writeFile(path, content),
    mkdir: async (path, options) => {
      await fs.mkdir(path, options);
      return undefined;
    },
    chmod: async (path, mode) => {
      modes.set(path, mode);
    },
    unlink: async () => {},
  };

  await installPortableLefthookHooks(productDir, deps);

  expect(commands).toEqual([
    formatCommand(LEFTHOOK_INSTALL_COMMAND, LEFTHOOK_INSTALL_ARGS),
    formatCommand(GIT_COMMAND, GIT_HOOKS_PATH_ARGS),
  ]);

  for (const hookName of hookNames) {
    const hookPath = join(hooksDir, hookName);
    const hookContent = await fs.readFile(hookPath, STATE_STORE_TEXT_ENCODING);
    const mode = modes.get(hookPath) ?? 0;

    expect(hookContent).toBe(renderPortableLefthookHook(hookName));
    expect(mode & executableModeMask).toBe(EXECUTABLE_HOOK_MODE & executableModeMask);
  }
}

export async function assertObsoletePortableHooksAreRemoved(): Promise<void> {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const fs = createInMemoryStateStoreFileSystem();
  const [configuredHook, obsoletePortableHook, handwrittenHook] = GIT_HOOK_NAMES;

  const hooksDir = join(productDir, GIT_DIRECTORY_NAME, GIT_HOOKS_DIRECTORY_NAME);
  const priorTemplateShim = renderPortableLefthookHook(obsoletePortableHook).replace(
    PORTABLE_HOOK_TOKENS.FROZEN_INSTALL,
    PORTABLE_HOOK_TOKENS.PNPM_EXEC_DELEGATION,
  );
  await fs.mkdir(hooksDir, { recursive: true });
  await fs.writeFile(join(productDir, LEFTHOOK_CONFIG_FILE), renderHookConfig([configuredHook]));
  await fs.writeFile(join(hooksDir, obsoletePortableHook), priorTemplateShim);
  await fs.writeFile(join(hooksDir, handwrittenHook), handwrittenHookContent);

  const deps: PortableHookInstallDeps = {
    run: async (command) => command === GIT_COMMAND ? hooksDir : "",
    readFile: (path) => fs.readFile(path, STATE_STORE_TEXT_ENCODING),
    writeFile: (path, content) => fs.writeFile(path, content),
    mkdir: async (path, options) => {
      await fs.mkdir(path, options);
      return undefined;
    },
    chmod: async () => {},
    unlink: async (path) => {
      await fs.rm(path);
    },
  };

  await installPortableLefthookHooks(productDir, deps);

  const installedHookNames = (await fs.readdir(hooksDir, { withFileTypes: true })).map((entry) => entry.name);

  expect(installedHookNames).not.toContain(obsoletePortableHook);
  expect(installedHookNames).toContain(handwrittenHook);
  expect(installedHookNames).toContain(configuredHook);
  await expect(fs.readFile(join(hooksDir, handwrittenHook), STATE_STORE_TEXT_ENCODING)).resolves.toBe(
    handwrittenHookContent,
  );
  await expect(fs.readFile(join(hooksDir, configuredHook), STATE_STORE_TEXT_ENCODING)).resolves.toBe(
    renderPortableLefthookHook(configuredHook),
  );
}
