# Issues: audit run projection

The four entries concern `tests/audit-probe-close-gate.compliance.l1.test.ts`, which the rule `probe-existence-close-gate` of [`audit-run-projection.md`](audit-run-projection.md) links.

## Only a caller run is tested against a committed claim of an unchanged sibling Probe

**Evidence:** the rule lets a committed claim stand only when no local run that is unsigned, failed or `caller`-only contradicts it. The case "refuses committed-claim fallback when a local driveMode caller run sits in the journal on an unchanged sibling Probe" covers the `caller` run. No case puts a failed run or an untrusted run beside a valid claim.

**Impact:** a gate that falls back to the claim beside a failed or an untrusted run passes every linked test.

**Settlement condition:** one case for a failed run and one for a run without a trusted signature, each beside a valid committed claim, expect the refusal and its standing.

## No environment holds more than one Probe row

**Evidence:** the rule requires every linked `Probe:` row on every covered Node. Each environment of `withCloseAuditGateEnv` holds one Node with one `Probe:` row.

**Impact:** a gate that checks only the first row, or only the first covered Node, passes every linked test.

**Settlement condition:** one case with two rows on a Node and one with two covered Nodes, where only the last Probe lacks its evidence, expect a refusal that names this Probe.

## No case finishes an audit that is no close audit with a key configured

**Evidence:** the rule limits the gate to a close-audit run. Every case that configures the key finishes a close audit.

**Impact:** a gate that is active on every audit run passes every linked test.

**Settlement condition:** a case finishes an audit run that is no close audit, with the key configured and a required Probe without evidence, and expects `approved`.

## No case records scope coverage `not-applicable` or `skipped` as an exemption

**Evidence:** the rule refuses `not-applicable` and `skipped` audit scope coverage as an exemption of a required Probe. The case "refuses prose-exempted Probe rows marked barred or deferred" covers the words in the spec text alone.

**Impact:** a gate that exempts the Probes of a Node whose scope unit is recorded `not-applicable` passes every linked test.

**Settlement condition:** a case records the scope unit of the Node with each of the two coverage statuses, leaves the required Probe without evidence, and expects the refusal.
