# Issues: probe evidence model

## An artifact name with two dots is refused

**Evidence:** the assertion `artifact-retained` of `probe-evidence-model.md` declares the artifact
name as `<slug>.<ext>`, and `PROBE_ARTIFACT_NAME_PATTERN` (`src/domains/verify/verify.ts`) admits
exactly one dot. In a file-scoped probe run on `spx/21-a.capability/probes/check/probe.md`, with its
`protocol` unit recorded, `spx verification run scope add` was given an `artifact` unit whose subject
is `run.transcript.txt` in the same directory. It exited 1 and printed:

```text
reason  payload does not satisfy: an artifact unit's subject names a file of the form <slug>.<ext>, other than probe.md, directly inside the protocol unit's directory at "subject"
```

The same command with `transcript.txt` exited 0. The spec-tree path grammar in
`src/lib/spec-tree/config.ts` holds the same two-part limit.

**Impact:** a probe that writes a name such as `run.transcript.txt` cannot record that file as its
artifact until the file is renamed. The refusal names the form but not the second dot as the cause.

**Settlement condition:** the spec either admits a name with several dots, with the validator and the
path grammar following it, or keeps the form and the refusal says that a name takes one dot.
