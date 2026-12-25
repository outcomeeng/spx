---
id: 01a27378-bd86-7012-84c7-d55b0221ace1
---

# Marketplace Install Check

PROVIDES the `marketplace-install` diagnose behavior — classifying the methodology marketplace's install state across every registered coding-agent plugin surface, expected-against-installed, and pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned marketplace-install diagnostic provider
SO THAT the `spx diagnose` engine in [spx/54-diagnose.domain/diagnose.spec.md](spx/54-diagnose.domain/diagnose.spec.md)
CAN fold marketplace-install health into the overall environment verdict

## Test.Mapping: [marketplace-install-classification](tests/marketplace-install.mapping.l1.test.ts)

The `marketplace-install` check maps observed plugin-surface marketplace registration and expected-plugin enablement readings to a fixed verdict, bucket, and remediation hint.

| Case                   | Observed marketplace and plugin readings                                                    | Verdict and bucket                          |
| ---------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- |
| installed              | each present plugin surface has the marketplace registered and every expected plugin active | `installed`, bucket `healthy`               |
| drifted                | marketplace registered, but an expected plugin is missing or installed yet disabled         | `drifted`, bucket `degraded`                |
| unregistered           | a present plugin surface lacks the marketplace registration                                 | `unregistered`, bucket `broken`             |
| plugin-cli-unavailable | marketplace facts are configured, but no registered plugin CLI is available                 | `plugin-cli-unavailable`, bucket `degraded` |
| not-applicable         | marketplace facts are not configured                                                        | `not-applicable`, bucket `not-applicable`   |
| unknown                | a plugin-surface observation command errors                                                 | `unknown`, bucket `unknown`                 |

## Audit: marketplace install boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer; concrete coding-agent plugin surfaces belong to child substrates under `spx/33-harness-environment.substrate/`.
