import { basename, dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { requireBelowTempRoot, TEMP_ROOT } from "@testing/harnesses/temp-root";

describe("temp-directory primitive — temp root", () => {
  it("admits a path below os.tmpdir() and refuses every path outside it, by climb or by shared prefix", () => {
    assertProperty(
      arbitraryPathSegment().filter((segment) => segment !== basename(TEMP_ROOT)),
      (segment) => {
        expect(requireBelowTempRoot(join(TEMP_ROOT, segment))).toBe(join(TEMP_ROOT, segment));

        const outside = [
          join(dirname(TEMP_ROOT), segment),
          `${TEMP_ROOT}${segment}`,
          `${TEMP_ROOT}/${segment}/../../${segment}`,
        ];
        for (const path of outside) {
          expect(() => requireBelowTempRoot(path)).toThrow();
        }
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("refuses the temp root itself", () => {
    expect(() => requireBelowTempRoot(TEMP_ROOT)).toThrow(TEMP_ROOT);
  });
});
