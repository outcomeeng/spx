---
id: 01a22896-4325-737d-9c14-14422aa200b5
---

# Recording Process Runner

PROVIDES a process runner that answers each command from scripted exits and output and records every command it receives
SO THAT a level-1 test of behavior that starts a subprocess
CAN observe every exit, output and signal outcome without starting a process

## Test.Property: process runner

- [scripted-exits](tests/recording-process-runner.property.l1.test.ts): For every generated script of commands, the runner returns for each command its scripted exit code or signal, standard output and standard error, and records the command, its arguments, its working directory and its environment in the order it received them.

## Test.Compliance: unscripted commands

- [unscripted-process-fails](tests/recording-process-runner.compliance.l1.test.ts): NEVER: the runner answers a command its script does not hold; such a command fails the test and names the command and its arguments.

## Test.Scenario: real boundary

- [agrees-with-process](tests/recording-process-runner.scenario.l2.test.ts):
  - Given one scripted command whose script is taken from a real run of that command in a temporary directory
  - When the command runs through the recording process runner and as a real process
  - Then both return the same exit code, standard output and standard error
