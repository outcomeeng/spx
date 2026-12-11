# Read Recorder

PROVIDES a Vitest worker-side recorder that observes the files its worker reads while a test module runs and leaves their absolute paths in the module's metadata
SO THAT the reporter of `spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler`, which sees no file a test opens at run time,
CAN append a test module's scope carrying every file the module opened, without reading any file itself

## Assertions

### Scenarios

- Given a real Vitest module that reads one data file at run time with the recorder registered in its worker, when the module finishes, then the absolute path of that data file appears in the module's metadata ([test](tests/read-recorder.scenario.l2.test.ts))
- Given a real Vitest module that reads a data file through a named `node:fs` import binding, when the module finishes, then the absolute path of that data file appears in the module's metadata ([test](tests/read-recorder.scenario.l2.test.ts))

### Properties

- For every sequence of file reads a module performs, including repeated reads and reads after a working-directory change, the module's metadata holds the sorted list of the unique absolute paths read, each resolved against the worker's working directory at the time of its read with symbolic links resolved, with an observed path that does not resolve to an existing file dropped while the read that targeted it fails unchanged, and holds no entry when the module read no file ([test](tests/read-recorder.property.l1.test.ts), [test](tests/read-recorder.scenario.l2.test.ts))

### Compliance

- ALWAYS: every wrapped `node:fs` read entry point delegates to the original function with the original arguments and returns its result unchanged, and a read that fails fails with the same error ([test](tests/read-recorder.compliance.l1.test.ts))
- ALWAYS: the recorder lives in a TypeScript test-language module under `src/test/languages/`, and its metadata key and setup-file path are exported from a constants module that holds no worker-side behavior, so the reporter names the recorder without importing its worker code ([audit])

### Test.Compliance: injected read functions

- only-effect-metadata: NEVER: over an injected table of functions, path resolver and module-metadata object, the recorder writes a file, journal event or output, alters a value a read returns, or, once restored, leaves anything changed but its own entry of the metadata ([test](tests/read-recorder.compliance.l1.test.ts))
- restores-every-function: ALWAYS: restoring the recorder returns every function of the injected table to its original value ([test](tests/read-recorder.compliance.l1.test.ts))

### Test.Scenario: real module

- real-module-unaffected:
  - Given a real Vitest module that reads one data file and writes nothing
  - When it runs once without the recorder and once with it
  - Then both runs report the same test results and output and leave the same files, and only the second holds the recorder's metadata entry ([test](tests/read-recorder.scenario.l2.test.ts))
- real-bindings-restored:
  - Given the recorder registered over the real `node:fs` module in a Vitest worker
  - When it is restored
  - Then every `node:fs` function it wrapped and every named binding of that module holds its original value ([test](tests/read-recorder.scenario.l2.test.ts))
