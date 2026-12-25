---
id: 01a22896-4325-7be8-b05b-89ae81366d3a
---

# Recording Git Runner

PROVIDES a git runner that answers each git command from a scripted repository state and records every command it receives
SO THAT a level-1 test of behavior that reads or changes a git repository
CAN run against a known repository state without starting a git process

## Test.Property: git runner

- [scripted-answers](tests/recording-git-runner.property.l1.test.ts): For every generated repository state and every git command that state scripts, the runner returns the scripted exit code, standard output and standard error, and records the command with its arguments in the order it received them.

## Test.Compliance: unscripted commands

- [unscripted-command-fails](tests/recording-git-runner.compliance.l1.test.ts): NEVER: the runner answers a git command its repository state does not script; such a command fails the test and names the command and its arguments.

## Test.Scenario: real boundary

- [agrees-with-git](tests/recording-git-runner.scenario.l2.test.ts):
  - Given one generated repository held both as a scripted repository state and as a real repository cloned from its committed bundle
  - When the same read commands run through the recording git runner and through real git
  - Then each command returns the same exit code and standard output from both
