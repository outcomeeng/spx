import { resolveMethodologyConfig } from "@/config/methodology-resolution";
import type { FileTree } from "@/lib/file-system/file-tree";
import { createFilesystemSpecTreeSource, type SpecTreeSource } from "@/lib/spec-tree";

/** The spec-tree source of the product at `productDir`, reading its tree and its configuration through `files`. */
export function createNodeStatusTreeSource(productDir: string, files: FileTree): SpecTreeSource {
  return createFilesystemSpecTreeSource({
    productDir,
    files,
    resolveMethodology: (directory) => resolveMethodologyConfig(directory, files),
  });
}
