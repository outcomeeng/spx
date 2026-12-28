# Open Issues

## External values reach the terminal without control-byte escaping

This node's terminal output path passes values that originated outside the product's own source straight to the process streams. [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) makes escaping a property of the composed value: an externally-originated segment is escaped where it is embedded, through the `src/lib/terminal-text/` primitive, while product-authored segments keep their bytes so styling and line structure survive. This node predates that invariant and has not migrated to it.

**Migrated:** the non-git-worktree fallback warning is composed where the product directory is resolved, in `src/domains/config/root.ts`, escaping the effective invocation directory, and the program-level warning write embeds it as composed text.

**Unescaped sites:**

- `src/interfaces/cli/config.ts` — `emit()` writes `result.stdout` and `result.stderr` — resolved config file content, and config-validation diagnostics quoting config field values and paths

**Impact:** a value carrying an escape byte (`0x1b`) can reposition the cursor, recolor the terminal, or clear the screen; a value carrying a line feed can forge an additional diagnostic line that reads as if spx emitted it. Whoever controls the named origins controls those bytes.

**Resolution:** compose this node's terminal-destined text through `src/lib/terminal-text/`, declaring each interpolated value authored or external at the point of composition; then add the node's own compliance assertion and co-located evidence that a control-byte-bearing value renders escaped. [`spx/54-diagnose.domain`](spx/54-diagnose.domain/diagnose.spec.md) carries the migrated shape and its evidence.

**Revisit condition:** before the next changeset touching this node's terminal output path.

## A needless type assertion stops the update of typescript-eslint to 8.77.0

**Evidence:** `@typescript-eslint/no-unnecessary-type-assertion` of typescript-eslint 8.77.0 reports an error at `src/commands/config/defaults.ts` line 13, on the assertion `config as Config`: <https://github.com/outcomeeng/spx/actions/runs/52351066955/job/161918570878>. The version on `main` reports none. The second error of that run stands in [spx/54-diagnose.domain/43-methodology-context.capability/ISSUES.md](spx/54-diagnose.domain/43-methodology-context.capability/ISSUES.md).

**Impact:** `spx validation lint` fails with that version, so the update cannot merge. Removing the assertion changes no behavior, but one recorded audit of this node reads the file and has to be made again.

**Settlement condition:** the assertion is gone, and `spx validation lint` reports no error on `src/commands/config/defaults.ts` with typescript-eslint 8.77.0 or later. The removal goes along with the next change that touches the file.
