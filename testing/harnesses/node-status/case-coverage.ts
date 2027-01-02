/**
 * Collects the set of case markers observed during an asynchronous run.
 *
 * @module testing/harnesses/node-status/case-coverage
 */
export async function collectObservedCases<T>(
  run: (mark: (observedCase: T) => void) => Promise<void>,
): Promise<ReadonlySet<T>> {
  const observed = new Set<T>();
  await run((observedCase) => {
    observed.add(observedCase);
  });
  return observed;
}
