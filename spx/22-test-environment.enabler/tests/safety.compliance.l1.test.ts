import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { requireBelowTempRoot } from "@testing/harnesses/temp-root";

describe("temp-directory primitive — temp root", () => {
  const tempRoot = resolve(tmpdir());

  it("admits a path below os.tmpdir() and refuses every path outside it, by climb or by shared prefix", () => {
    assertProperty(
      arbitraryPathSegment().filter((segment) => segment !== basename(tempRoot)),
      (segment) => {
        expect(requireBelowTempRoot(join(tempRoot, segment))).toBe(join(tempRoot, segment));

        const outside = [
          join(dirname(tempRoot), segment),
          `${tempRoot}${segment}`,
          `${tempRoot}/${segment}/../../${segment}`,
        ];
        for (const path of outside) {
          expect(() => requireBelowTempRoot(path)).toThrow();
        }
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("refuses the temp root itself", () => {
    expect(() => requireBelowTempRoot(tempRoot)).toThrow(tempRoot);
  });
});
