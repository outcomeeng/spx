---
malleability: spec
---

# Understand Payload

PROVIDES the configured Outcome Engineering foundation as the Full body of the coding-agent-specific vendored understand core
SO THAT an agent beginning a session or recovering after compaction
CAN load the methodology foundation and requested product context through one deterministic `show --methodology` projection

## Assertions

### Scenarios

- Given the packaged executable and `--methodology`, when `spx spec context show` runs, then its stdout carries the selected bundle's core body first as one Full document ([test](tests/understand-payload.scenario.l2.test.ts))
- Given `--methodology`, when the `show` projection is computed, then it reads the selected bundle's schema-version-1 `skills/understand/manifest.json`, resolves its singular contained `core`, and places the core body first as one Full document ([test](tests/understand-payload.scenario.l1.test.ts))
- Given a `skills/understand/manifest.json` resolved through a symbolic link, when the bundle's manifest is read for `show --methodology`, then a target resolving inside the selected bundle tree succeeds and a target escaping the tree fails with the unreadable-manifest diagnostic ([test](tests/understand-payload.scenario.l1.test.ts), [test](tests/understand-payload.scenario.l2.test.ts))
- Given `--methodology`, when `show` frames the methodology document, then its path is the package-root-relative bundle address followed by the manifest's core value, a resource identity and never a product target ([test](tests/understand-payload.scenario.l1.test.ts))
- Given an exact configured methodology version, when the methodology line is selected, then the line is that version's `MAJOR.MINOR` ([test](tests/understand-payload.scenario.l1.test.ts))
- Given a declared `migratingFrom`, when the methodology line is selected, then the declared version's tree serves the migration ([test](tests/understand-payload.scenario.l1.test.ts))

### Mappings

- `--coding-agent <name>` selects the coding agent; without it, an established `CODEX_THREAD_ID` marker selects Codex, and otherwise an established `CLAUDE_SESSION_ID` or `CLAUDE_ENV_FILE` marker selects Claude, in the precedence [spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler/21-methodology-source.adr.md](spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler/21-methodology-source.adr.md) declares; with no marker established, the single coding agent shipped for the line is selected, and several remaining agents fail as ambiguous. ([test](tests/understand-payload.mapping.l1.test.ts))

### Compliance

- ALWAYS: the manifest, source record, reference catalog, templates, and examples remain absent from `show` ([test](tests/understand-payload.compliance.l1.test.ts))
- ALWAYS: every reference path the delivered core body names addresses a resource the selected bundle ships, through a path an agent resolves against the framed bundle path, so no `${CLAUDE_SKILL_DIR}` placeholder reaches the agent and the agent can open each reference the core names and fill the Template root its marker records ([test](tests/understand-payload.scenario.l2.test.ts), [test](tests/understand-payload.compliance.l1.test.ts))
- ALWAYS: SPX persists no context state between `show` invocations ([test](tests/understand-payload.compliance.l1.test.ts))
- ALWAYS: each `show` invocation projects from tracked product content, shipped methodology content, options, accepted canonical targets, and the selected coding agent alone ([test](tests/understand-payload.compliance.l1.test.ts))
- ALWAYS: a workflow resolves an explicitly needed core-relative resource against the framed bundle path ([audit])
- ALWAYS: after compaction the agent requests `show --methodology` again ([audit])

### Test.Scenario: cli agent selection

- [cli-agent-markers](tests/understand-payload.scenario.l1.test.ts):
  - Given the `spx spec` CLI and four invocations of `spx spec context show --methodology`: with only `CLAUDE_SESSION_ID` in the invocation environment, with only `CLAUDE_ENV_FILE`, with `CODEX_THREAD_ID` beside `CLAUDE_SESSION_ID`, and with `--coding-agent claude` beside `CODEX_THREAD_ID`
  - When each runs
  - Then they deliver the Claude, the Claude, the Codex and the Claude bundle's core body, in that order
- [packaged-agent-marker-boundary](tests/understand-payload.scenario.l2.test.ts):
  - Given the packaged executable and `CODEX_THREAD_ID` in the process environment
  - When `spx spec context show --methodology` runs
  - Then it delivers the Codex bundle's core body through the process boundary
