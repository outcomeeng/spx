import { CONFIG_FILE_FORMAT, configFileForFormat, parseConfigFileSections } from "@/config/index";
import type { Config } from "@/config/types";
import type { ResolvedProductDir } from "@/domains/config/root";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { TESTING_SECTION, type TestingConfig } from "@/test/config";

export type ProductContextCliRun = {
  readonly exitCodes: readonly number[];
  readonly stderr: string;
  readonly stdout: string;
};

export type ProductContextCliRunOptions = {
  readonly processCwd: string;
  /** Supplies the product directory in place of the Git-backed resolver, for cases whose claim is not the Git contract. */
  readonly resolveProductDir?: (cwd: string) => ResolvedProductDir;
  /** Supplies domain registrations in place of the default CLI registry, for in-memory level-1 tests. */
  readonly domains?: readonly Domain[];
};

class ProductContextCliRunExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

export async function runProductContextCli(
  args: readonly string[],
  options: ProductContextCliRunOptions,
): Promise<ProductContextCliRun> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCodes: number[] = [];
  const program = createCliProgram({
    processCwd: () => options.processCwd,
    ...(options.resolveProductDir === undefined ? {} : { resolveProductDir: options.resolveProductDir }),
    ...(options.domains === undefined ? {} : { domains: options.domains }),
    writeStdout: (output) => stdout.push(output),
    writeStderr: (output) => stderr.push(output),
    setExitCode: (exitCode) => exitCodes.push(exitCode),
    exit: (exitCode) => {
      exitCodes.push(exitCode);
      throw new ProductContextCliRunExit(exitCode);
    },
  });

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof ProductContextCliRunExit)) throw error;
  }

  return {
    exitCodes,
    stderr: stderr.join(""),
    stdout: stdout.join(""),
  };
}

export function parseProductContextJsonConfig(raw: string, productDir: string): Config {
  const parsed = parseConfigFileSections(
    configFileForFormat(productDir, CONFIG_FILE_FORMAT.JSON, raw),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

export function productContextTestingConfig(config: Config): TestingConfig {
  return config[TESTING_SECTION] as TestingConfig;
}
