# Issues

## A failing post-spawn holder-record write misreports a running child as unstarted: `src/lib/host-command-lock/host-command-lock.ts` `runOutermost spawnChild` [`spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md`](spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md)

`spawnChild` calls `fs.writeHolderRecord` after `deps.spawn` has started the child. A throwing write (ENOSPC, EIO) leaves the spawn try-block before the exit and error listeners are registered. The supervisor then rejects, closes its descriptor copy, and `runOutermost` reports `SPAWN_FAILED` with `started:false` and exit 127, while the child runs in its own process group, holds the inherited descriptor, and keeps the slot unobserved.

**Impact:** the result line contradicts the terminal-result guarantee of [spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md](spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md): a started child is reported as not started, and its slot stays held without a supervisor observing it.

**Resolution:** guard the post-spawn record write so a failure leaves the child supervised and reported, or terminate the spawned group and report how it ended. The case `never reports its running child as not started` in `spx/21-infrastructure.enabler/11-host-command-lock.substrate/tests/admission.scenario.l1.test.ts` fails until then.

**Revisit condition:** when the node's supervision code is next changed.
