# Context fidelity

The protocol lives at `probes/context-fidelity/probe.md`, the target of the context-ingestion node's `[probe]` assertions. Working runs write under `runs/` inside this directory, which git ignores, each into a directory allocated for that run alone; every attested run retains at least one inspectable artifact beside this file.

## Intent

The operator expects `spx spec context show` and `list` to give an agent the product truth that context loading defines for a target, so a session loads context through one deterministic command and need not walk `spx/` by hand. A run on spx's own tree, with real decisions, notes, and a declared migration, shows whether the command delivers that product truth. The comparator is therefore a read set computed for each target independently of `show`, and the read set is exactly this enumeration:

- the product spec, every ancestor spec, and the explicit target's spec, in Full;
- at each ancestor level, only the decisions at a lower index than the child the path continues through, in Full, and every decision the explicit target directly contains, in Full;
- siblings along the path and the explicit target's immediate children, by their published contract, the Digest opening;
- every decision a selected document's complete source cites in the binding form — a Markdown inline link whose href is the decision's full path from `spx/` — resolved transitively, once, in Full;
- the explicit target's outcome record in Full;
- every `ISSUES.md` on the path, and the target's knowledge index, by path only;
- harness guides (`CLAUDE.md`, `AGENTS.md`), `spx/local/` overlays, `PLAN.md`, and evidence under `tests/`, `evals/`, and `probes/`, outside.

For every entry of that read set the protocol computes, before any `show` or `list` command runs, four expectations: the entry itself, its position, its content, and its projection mode, together with the selection reason each requested target records for it and, on an entry holding at least one `cited-decision` selection, the citing documents its `citedBy` records. Any difference between those expectations and what `show` or `list` delivers fails the probe. Two completed runs over one immutable subject produce identical output.

The probe also records what `/contextualize` from spec-tree plugin 0.101.3 loads for each target. Each place where `/contextualize` departs from the read set is recorded as a plugins defect for outcomeeng/changes#297, never as a `show` or `list` failure.

## Environment and preconditions

- A worktree of the spx repository, checked out at the commit under verification, with its `spx.config.yaml` declaring `methodology.version: 4.0.0` and `methodology.migratingFrom: 3.2.0`.
- `openssl` is on `PATH`, because step 1 draws the run directory's random suffix with `openssl rand -hex 4`.
- `pnpm install` complete in that worktree. Every command runs from the worktree root through `tsx src/cli.ts`, so the live source is under test, not the global `spx` build.
- The worktree is clean (`git status --short` prints nothing), so the tracked tree the command reads equals the committed tree.
- The worktree's branch is current with its base: `/sync-base` reports `already_current`, so no synchronization a later step performs moves the head.
- Git ignores the probe's `runs/` directory: `git check-ignore -q spx/31-spec-domain.enabler/43-context-ingestion.enabler/probes/context-fidelity/runs/probe-check/head.txt` exits zero, so working output never dirties the tree a later step reads.
- Spec-tree plugin 0.101.3 is installed for the coding agent that records the `/contextualize` read-set, and that agent session has loaded `/understand`.
- Harness guides and `spx/local/` overlays lie outside `show`, `list`, and the comparison: a row for such a file records the boundary and decides nothing.
- `PROBE` names this directory, `spx/31-spec-domain.enabler/43-context-ingestion.enabler/probes/context-fidelity`. One capture session performs both capture runs and the comparison of step 9, and holds the two run directories it allocates at step 1 as `RUN_1` and `RUN_2`. The `/contextualize` recording of step 2 runs in a separate fresh agent session, which records each target into the run directory of the run in progress. `RUN` names the directory of the run in progress.
- Every `show` and `list` capture runs through this shell function, defined once in the shell that performs the runs:

  ```bash
  capture() { out="$1"; shift; "$@" > "$RUN/$out" 2> "$RUN/$out.stderr"; echo "$?" > "$RUN/$out.exit"; }
  ```

  `capture <out> <command...>` writes the command's standard output to `"$RUN/<out>"`, its standard error to `"$RUN/<out>.stderr"`, and its exit status to `"$RUN/<out>.exit"`. A capture whose exit status is not `0`, or whose standard output is empty, fails the run.

## Protocol

The probed targets on spx's tree, each chosen for the assertions it exercises:

| Id | Target                                                                                 | Exercises                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0 | no target                                                                              | the targetless projection: product spec in Full, node specs at depths 1 and 2 in Digest, decisions at depths 0 to 2 in Digest, and `ISSUES.md` path-only references                                                                                                                                                                                                                                                                                                                             |
| T1 | `spx/`                                                                                 | the explicit product-root target: product and root decisions in Full under the `target` reason, top-level nodes in Digest, and its intended difference from T0                                                                                                                                                                                                                                                                                                                                  |
| T2 | `spx/31-spec-domain.enabler/43-context-ingestion.enabler/43-target-resolution.enabler` | ancestor decisions: root decisions below index 31, [spx/31-spec-domain.enabler/43-context-ingestion.enabler/32-context-manifest-schema.pdr.md](spx/31-spec-domain.enabler/43-context-ingestion.enabler/32-context-manifest-schema.pdr.md) below index 43, and the target's own ADR in Full                                                                                                                                                                                                      |
| T3 | `spx/23-spec-tree.enabler/48-skill-conformance-oracle.enabler`                         | ancestor decisions below the root: [spx/23-spec-tree.enabler/15-public-library-surface.adr.md](spx/23-spec-tree.enabler/15-public-library-surface.adr.md), [spx/23-spec-tree.enabler/21-kind-registry.adr.md](spx/23-spec-tree.enabler/21-kind-registry.adr.md), and [spx/23-spec-tree.enabler/26-filename-grammar.adr.md](spx/23-spec-tree.enabler/26-filename-grammar.adr.md) below index 48 in Full, the target's own ADR in Full, and the target's `PLAN.md` outside both `show` and `list` |
| T4 | `spx/18-state.enabler/32-worktree-topology.enabler`                                    | root decisions below index 18, among them [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md), and [spx/18-state.enabler/11-state.pdr.md](spx/18-state.enabler/11-state.pdr.md) below index 32, in Full, with the target's own ADR in Full                                                                                                                                                                                                                                   |
| T5 | T2, T3, and T4 in one call                                                             | multi-target composition: each entry appears once at its highest mode, such as `spx/23-spec-tree.enabler/spec-tree.md` in Full as T3's ancestor and in Digest as a sibling on the T2 and T4 paths, and target order does not change output                                                                                                                                                                                                                                                      |

`list` requires one or more targets, so T0 has no `list` capture and its `list` comparison is inapplicable; every other comparison applies to every target.

Steps 1 to 8 make up one run. The capture session performs them, step 2 apart, which the separate `/contextualize` session performs, once for the first run, recording its directory as `RUN_1`, then again from step 1 for the second run, recording its directory as `RUN_2`. A run is completed when every one of its steps finishes and no capture fails it.

1. Allocate the run directory and record the start subject:
   - `RUN="$PROBE/runs/$(git rev-parse HEAD)-$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 4)"`, then `mkdir "$RUN"`. The directory name carries the full head SHA, a UTC timestamp, and a random suffix; `mkdir` without `-p` fails when the directory exists, and a failed `mkdir` fails the run.
   - `git rev-parse HEAD > "$RUN/start.head.txt"` and `git status --short > "$RUN/start.status.txt"`. The status file must be empty. `<commit>` below is the contents of `"$RUN/start.head.txt"`.
2. In a fresh agent session on the same worktree, separate from the capture session, after `/understand`, invoke `/contextualize spx/`, then `/contextualize` on each of T2, T3, and T4. For each one, write the manifest the skill emits to `"$RUN/<id>.contextualize.txt"`, together with every document path it read, and mark each path as read in full or listed only. T0 and T1 record against the `spx/` invocation; T5 records against the union of the T2, T3, and T4 invocations. Each `/contextualize` synchronizes through `/sync-base` before it loads, and every such synchronization finishes in this step, before any capture; its reported status is recorded in the same file.
3. Before running any `show` or `list` command of this run, write `"$RUN/<id>.expected.json"` for each target T0 to T5, derived from `git ls-files spx` and the tracked documents' source at `<commit>` alone. It is an array with one object per expected entry, in expected position, carrying:
   - `path`, the entry's canonical path;
   - `mode`, `full`, `digest`, or `reference`, as the read set of the Intent assigns it;
   - `selections`, for T1 to T5, one `{ "target", "reason" }` object per requested target that selects the entry, in ordinal order of canonical target path, each reason the first that applies for that target in the precedence [spx/31-spec-domain.enabler/43-context-ingestion.enabler/32-context-manifest-schema.pdr.md](spx/31-spec-domain.enabler/43-context-ingestion.enabler/32-context-manifest-schema.pdr.md) declares;
   - `citedBy`, for T1 to T5, exactly when at least one of the entry's expected selections has reason `cited-decision`: the path of every selected document whose complete source cites it in the binding form the read set of the Intent declares, in the expected position order of those documents;
   - `metadata`, the front matter the content-projection assertions of `spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-content-projection.capability/content-projection.spec.md` select: for an output node, `malleability` only when its source front matter carries it, and nothing else;
   - `content`: for a Full entry, the bytes `git show <commit>:<path>` prints, after the front-matter selection those assertions declare; for a Digest entry, the decision statement or kind-registry opening those assertions select from the same bytes; for a reference, nothing, since a reference carries its path only.

   The expected position of a tree entry is its place in the total order the read-set ordering assertions of `spx/31-spec-domain.enabler/43-context-ingestion.enabler/54-read-set-projection.enabler/read-set-projection.md` declare, which place each walked directory's own spec, `ISSUES.md` reference, outcome record, and `knowledge/index.md` reference relative to its decisions and child nodes and fix the equal-index tie-break. Cited decisions that no requested target's structural walk selects follow every tree entry, in the order `spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-citation-provenance.enabler/citation-provenance.md` declares. T0, the targetless projection, takes the read set the targetless rule of that spec declares: the product spec in Full, node specs at depths 1 and 2 and decisions at depths 0 to 2 in Digest, and `ISSUES.md` at those depths by path. T5 takes the union of the T2, T3, and T4 read sets, each entry once at the highest mode any of them selects, ordered `full` over `digest` over `reference`, with every selection the three targets record for it, each target's selection reason taken from its own read set and its `cited-decision` selection from its own citation closure.
4. Capture the targetless projection T0:
   - `capture t0.show.txt tsx src/cli.ts spec context show`
   - `capture t0.show.json tsx src/cli.ts spec context show --json`
5. For each target T1 to T4, written as `<target>` with output prefix `<id>` (`t1` for `spx/`, then `t2`, `t3`, `t4`):
   - `capture <id>.show.txt tsx src/cli.ts spec context show <target>`
   - `capture <id>.show.json tsx src/cli.ts spec context show <target> --json`
   - `capture <id>.list.txt tsx src/cli.ts spec context list <target>`
   - `capture <id>.list.json tsx src/cli.ts spec context list <target> --json`
6. Capture the multi-target call T5, with `<T5>` standing for `spx/31-spec-domain.enabler/43-context-ingestion.enabler/43-target-resolution.enabler spx/23-spec-tree.enabler/48-skill-conformance-oracle.enabler spx/18-state.enabler/32-worktree-topology.enabler`:
   - `capture t5.show.txt tsx src/cli.ts spec context show <T5>`
   - `capture t5.show.json tsx src/cli.ts spec context show <T5> --json`
   - `capture t5.list.txt tsx src/cli.ts spec context list <T5>`
   - `capture t5.list.json tsx src/cli.ts spec context list <T5> --json`
   - As the argument-order observation, `capture t5.reversed.show.txt tsx src/cli.ts spec context show spx/18-state.enabler/32-worktree-topology.enabler spx/23-spec-tree.enabler/48-skill-conformance-oracle.enabler spx/31-spec-domain.enabler/43-context-ingestion.enabler/43-target-resolution.enabler`, and `cmp "$RUN/t5.show.txt" "$RUN/t5.reversed.show.txt"` exits zero.
7. For each target, write `"$RUN/<id>.comparison.md"` with these checks, each recorded as a table:
   - **`show` against the expectation.** One row per position present in `<id>.expected.json` or `<id>.show.json`. `show`'s mode for an entry is `reference` for a reference entry, and for a document the mode whose expected content its `content` equals. The row fails when the entry at that position differs from the expected entry in path, mode, content bytes, or selected metadata, or when either side has no entry at that position.
   - **`list` against the expectation**, for T1 to T5. One row per position present in `<id>.expected.json` or `<id>.list.json`. The row fails when the entry at that position differs from the expected entry in path, mode, selections, or `citedBy`, a `citedBy` present on one side alone included, or when either side has no entry at that position.
   - **Text against JSON.** For `show`, the frames of `<id>.show.txt`, read in order, carry the same paths, metadata, and content bytes as the entries of `<id>.show.json`. For `list`, T1 to T5, the entry lines and indented selection lines of `<id>.list.txt`, read in order, carry the same paths, modes, reasons, and targets as `<id>.list.json`; the entry line of each entry whose `<id>.expected.json` object carries `citedBy` continues after its path with one space and `(cited by <path>, <path>)`, naming exactly those expected `citedBy` paths in their expected order, each separated from the next by a comma and one space, and every other entry line ends at its path. Every difference is a fidelity failure.
   - **`/contextualize` against the read set.** One row per path in the read set or the `/contextualize` record, naming how `/contextualize` loaded it (read, listed, or absent). A row where `/contextualize` differs from the read set is recorded as a plugins defect for outcomeeng/changes#297 and decides nothing about `show` or `list`.
8. Record the end subject: `git rev-parse HEAD > "$RUN/end.head.txt"` and `git status --short > "$RUN/end.status.txt"`. The run completes only when `end.head.txt` equals `start.head.txt` and `end.status.txt` is empty. Any movement of the subject — a differing head, a non-empty status, or a `/contextualize` synchronization at step 2 that moved the head — invalidates the run and its pair; an invalid pair decides nothing, and a new pair of runs replaces it.
9. After both runs complete, compare exactly `RUN_1` and `RUN_2`, and no other directory under `runs/`:
   - `cmp "$RUN_1/start.head.txt" "$RUN_2/start.head.txt"` exits zero, so the pair has one subject; a difference invalidates the pair.
   - `diff -r "$RUN_1" "$RUN_2"` reports differences in no `*.show.*` or `*.list.*` file, their `.stderr` and `.exit` records included. Any such difference fails the two-run assertion.
10. Copy the retained artifacts beside this file, `RUN_1` into `attested/run-1/` and `RUN_2` into `attested/run-2/`: each run's subject records (`start.head.txt`, `start.status.txt`, `end.head.txt`, `end.status.txt`), its captures (`*.show.*` and `*.list.*`, with their `.stderr` and `.exit` records), and its `*.expected.json`, `*.contextualize.txt`, and `*.comparison.md` files, together with the step 9 output as `attested/two-run.txt`. Link each one from the attested run.

A change to a declaration the probe attests, to this protocol, to an artifact the attested run retains, or to the implementation of `show` or `list` renews the probe: the attested run no longer stands, and a new pair of runs over the changed subject replaces it.

## Attested run

None stands. The pair of runs of 2026-10-10 attested declarations that spx's move to methodology 4.0 relocates, so it was removed as stale; one new pair of runs on the 4.0 tree replaces it. The Author's tools stay beside the attested runs: [attested/tools/oracle.py](attested/tools/oracle.py), [attested/tools/compare.py](attested/tools/compare.py) and [attested/tools/capture.sh](attested/tools/capture.sh).

## Verdict

`not-run`. No attested run stands.

## Limitations

- The read set binds a citation only in the binding form, a Markdown inline link whose href is the cited decision's full path from `spx/`. A decision a selected document names only in a bare or code-span path stays outside the read set, while `/contextualize` reads it because its scan matches any full path; each such row is recorded as a `/contextualize` departure.
- The probe exercises citation binding only through the citations the selected documents carry at the commit under verification. Transitive citation binding, the canonical order of cited decisions outside the structural walk, and a structurally selected cited decision appearing once are exercised only where those documents carry the binding form the read set of the Intent declares, and the attested run records which of them it observed.
- The probe runs on spx's own tree only. A product that declares methodology `3.2` alone, `4.0` alone, or a 4.0-shaped tree is not probed, so the 4.0 node kinds and `{slug}.spec.md` node specs are not exercised.
- The expectations are derived by the Author from the tracked tree, and `/contextualize` reports its read-set as agent-written prose, so steps 2 and 3 depend on each record being complete. The comparison checks selection, position, mode, selected metadata, content bytes, and selection reasons. It does not check whether the agent used what it read.
- `--methodology` and `--coding-agent` are not exercised, because the read set carries no methodology foundation to compare against.
