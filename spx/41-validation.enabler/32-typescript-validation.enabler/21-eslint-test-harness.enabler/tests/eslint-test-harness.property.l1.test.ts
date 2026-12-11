import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { severityOf } from "@testing/harnesses/validation/rule-tester";

describe("eslint rule-tester harness — severityOf", () => {
  it("reads every numeric rule config as its severity", () => {
    assertProperty(
      fc.integer(),
      (severity) => {
        expect(severityOf(severity)).toBe(severity);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("reads every numeric array head as its severity", () => {
    assertProperty(
      fc.tuple(fc.integer(), fc.array(fc.anything())),
      ([severity, options]) => {
        expect(severityOf([severity, ...options])).toBe(severity);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("maps every nonnumeric config to no severity", () => {
    const isNumber = (value: unknown): value is number => typeof value === typeof Number.NaN;
    assertProperty(
      fc.anything().filter((value) =>
        !isNumber(value)
        && !(Array.isArray(value) && isNumber(value[0]))
      ),
      (config) => {
        expect(severityOf(config)).toBeUndefined();
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
