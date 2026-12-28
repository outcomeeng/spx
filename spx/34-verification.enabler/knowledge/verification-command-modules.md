---
type: Decision Rationale
description: Why one Commander descriptor holds the whole verification command family, moved from the rationale of the module structure ADR.
---

# Verification command modules

This entry holds the basis of [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md).

One Commander descriptor holds the whole family because the composition root registers each command domain at the root program, so a second descriptor has no `verification` command to attach to. Recording a run and driving a verifier are separate command modules behind that descriptor, because the recorder serves a caller and spx alike and must not know which of them drives the run.
