---
id: 01a22896-4325-7131-8fb6-277585f73616
---

# Controlled Clock

PROVIDES a clock whose time advances only when a test advances it
SO THAT a level-1 test of behavior that reads time, waits or times out
CAN observe every timed outcome without waiting in real time

## Test.Property: clock

- [advance-only](tests/controlled-clock.property.l1.test.ts): For every generated start time and sequence of advances in milliseconds, unbounded above and each at least zero, the clock reads the start time plus the sum of the advances made so far, and every timer due at or before that time fires exactly once, in order of its due time.
