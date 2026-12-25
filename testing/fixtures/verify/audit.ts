/**
 * Inert whole audit payloads: scope units, findings and terminal-validation inputs, each held as the
 * JSON document a payload source would hold.
 *
 * @module fixtures/verify/audit
 */

/** The name of each inert audit payload fixture. */
export const AUDIT_FIXTURE = {
  TERMINAL_VALID: "terminal-valid",
  TERMINAL_METADATA: "terminal-metadata",
  TERMINAL_DUPLICATE_ROOT: "terminal-duplicate-root",
  ROOT: "root",
  CHILD: "child",
  ORPHAN: "orphan",
  MISSING_CLASS: "missing-class",
  MISSING_MESSAGE: "missing-message",
  UNKNOWN_UNIT: "unknown-unit",
  EMPTY_EVIDENCE: "empty-evidence",
} as const;

export type AuditFixture = (typeof AUDIT_FIXTURE)[keyof typeof AUDIT_FIXTURE];

/** Each fixture's payload, by name. */
export const AUDIT_FIXTURE_PAYLOADS: Readonly<Record<AuditFixture, unknown>> = {
  [AUDIT_FIXTURE.TERMINAL_VALID]: {
    "terminalStatus": "approved",
    "events": [
      {
        "specversion": "1.0",
        "id": "root",
        "source": "/spx/verify",
        "type": "sh.spx.verify.scope",
        "time": "2026-09-08T00:00:00.000Z",
        "attempt": 1,
        "data": {
          "idempotencyKey": "root",
          "payload": {
            "unitId": "draft",
            "auditClass": "coordination",
            "auditKind": "change",
            "subject": "draft.md",
            "coverageRequirement": "required",
            "coverageStatus": "audited",
            "priorContext": {
              "changedFilePartition": "draft.md",
              "concernPartition": "change"
            },
            "expectedProducer": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            },
            "recordedByRunDriver": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            }
          }
        },
        "streamid": "fixture",
        "seq": 1,
        "runid": "fixture"
      }
    ],
    "selector": {
      "scopeType": "file",
      "scopeIdentity": "draft.md"
    }
  },
  [AUDIT_FIXTURE.TERMINAL_METADATA]: {
    "terminalStatus": "approved",
    "events": [
      {
        "specversion": "1.0",
        "id": "root",
        "source": "/spx/verify",
        "type": "sh.spx.verify.scope",
        "time": "2026-09-08T00:00:00.000Z",
        "attempt": 1,
        "data": {
          "idempotencyKey": "root",
          "payload": {
            "unitId": "draft",
            "auditClass": "coordination",
            "auditKind": "change",
            "subject": "draft.md",
            "coverageRequirement": "required",
            "coverageStatus": "audited",
            "priorContext": {
              "changedFilePartition": "draft.md",
              "concernPartition": "change"
            },
            "expectedProducer": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            },
            "recordedByRunDriver": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            }
          }
        },
        "streamid": "fixture",
        "seq": 1,
        "runid": "fixture"
      }
    ],
    "selector": {
      "scopeType": "file",
      "scopeIdentity": "draft.md"
    },
    "metadata": {
      "note": "Unexpected metadata"
    }
  },
  [AUDIT_FIXTURE.TERMINAL_DUPLICATE_ROOT]: {
    "terminalStatus": "approved",
    "events": [
      {
        "specversion": "1.0",
        "id": "root",
        "source": "/spx/verify",
        "type": "sh.spx.verify.scope",
        "time": "2026-09-08T00:00:00.000Z",
        "attempt": 1,
        "data": {
          "idempotencyKey": "root",
          "payload": {
            "unitId": "draft",
            "auditClass": "coordination",
            "auditKind": "change",
            "subject": "draft.md",
            "coverageRequirement": "required",
            "coverageStatus": "audited",
            "priorContext": {
              "changedFilePartition": "draft.md",
              "concernPartition": "change"
            },
            "expectedProducer": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            },
            "recordedByRunDriver": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            }
          }
        },
        "streamid": "fixture",
        "seq": 1,
        "runid": "fixture"
      },
      {
        "specversion": "1.0",
        "id": "duplicate",
        "source": "/spx/verify",
        "type": "sh.spx.verify.scope",
        "time": "2026-09-08T00:00:00.000Z",
        "attempt": 1,
        "data": {
          "idempotencyKey": "duplicate",
          "payload": {
            "unitId": "duplicate",
            "auditClass": "coordination",
            "auditKind": "change",
            "subject": "draft.md",
            "coverageRequirement": "required",
            "coverageStatus": "audited",
            "priorContext": {
              "changedFilePartition": "draft.md",
              "concernPartition": "change"
            },
            "expectedProducer": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            },
            "recordedByRunDriver": {
              "producerKind": "agent",
              "agentName": "change-auditor",
              "agentOwningPluginName": "work",
              "skillName": "audit-change",
              "skillOwningPluginName": "work",
              "invocationRole": "audit"
            }
          }
        },
        "streamid": "fixture",
        "seq": 2,
        "runid": "fixture"
      }
    ],
    "selector": {
      "scopeType": "file",
      "scopeIdentity": "draft.md"
    }
  },
  [AUDIT_FIXTURE.ROOT]: {
    "unitId": "draft",
    "auditClass": "coordination",
    "auditKind": "change",
    "subject": "draft.md",
    "coverageRequirement": "required",
    "coverageStatus": "audited",
    "priorContext": {
      "changedFilePartition": "draft.md",
      "concernPartition": "change"
    },
    "expectedProducer": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "recordedByRunDriver": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    }
  },
  [AUDIT_FIXTURE.CHILD]: {
    "unitId": "child",
    "auditClass": "coordination",
    "auditKind": "change",
    "subject": "related.md",
    "coverageRequirement": "required",
    "coverageStatus": "audited",
    "priorContext": {
      "changedFilePartition": "draft.md",
      "concernPartition": "change"
    },
    "expectedProducer": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "recordedByRunDriver": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "parentUnitId": "draft"
  },
  [AUDIT_FIXTURE.ORPHAN]: {
    "unitId": "orphan",
    "auditClass": "coordination",
    "auditKind": "change",
    "subject": "related.md",
    "coverageRequirement": "required",
    "coverageStatus": "audited",
    "priorContext": {
      "changedFilePartition": "draft.md",
      "concernPartition": "change"
    },
    "expectedProducer": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "recordedByRunDriver": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "parentUnitId": "unrecorded"
  },
  [AUDIT_FIXTURE.MISSING_CLASS]: {
    "unitId": "draft",
    "auditKind": "change",
    "subject": "draft.md",
    "coverageRequirement": "required",
    "coverageStatus": "audited",
    "priorContext": {
      "changedFilePartition": "draft.md",
      "concernPartition": "change"
    },
    "expectedProducer": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "recordedByRunDriver": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    }
  },
  [AUDIT_FIXTURE.MISSING_MESSAGE]: {
    "unitId": "draft",
    "producerIdentity": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "producerProvenance": {
      "agentOwningPluginVersion": "1.0.0",
      "skillOwningPluginVersion": "1.0.0"
    },
    "rule": "change-intent",
    "severity": "blocking",
    "location": "draft.md:1",
    "evidence": {
      "observed": "No output section",
      "expected": "A declared output"
    }
  },
  [AUDIT_FIXTURE.UNKNOWN_UNIT]: {
    "unitId": "unrecorded",
    "producerIdentity": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "producerProvenance": {
      "agentOwningPluginVersion": "1.0.0",
      "skillOwningPluginVersion": "1.0.0"
    },
    "rule": "change-intent",
    "severity": "blocking",
    "location": "draft.md:1",
    "message": "The Change lacks an output.",
    "evidence": {
      "observed": "No output section",
      "expected": "A declared output"
    }
  },
  [AUDIT_FIXTURE.EMPTY_EVIDENCE]: {
    "unitId": "draft",
    "producerIdentity": {
      "producerKind": "agent",
      "agentName": "change-auditor",
      "agentOwningPluginName": "work",
      "skillName": "audit-change",
      "skillOwningPluginName": "work",
      "invocationRole": "audit"
    },
    "producerProvenance": {
      "agentOwningPluginVersion": "1.0.0",
      "skillOwningPluginVersion": "1.0.0"
    },
    "rule": "change-intent",
    "severity": "blocking",
    "location": "draft.md:1",
    "message": "The Change lacks an output.",
    "evidence": {}
  },
};
