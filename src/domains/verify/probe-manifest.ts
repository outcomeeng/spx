/**
 * Signed Probe manifests and eight-digest composite pins.
 *
 * A trusted `driveMode: spx` probe run binds its execution environment and recorded trajectories
 * into an eight-digest composite tuple (`ProbeCompositePin`) signed with Ed25519 over the
 * canonical JSON of that tuple. Both the probe verification-type validators and `spx.status.json`
 * claim parsing, folding, currency invalidation, and comparison consume this single contract.
 *
 * @module domains/verify/probe-manifest
 */
import { createHash, type KeyObject, sign, verify } from "node:crypto";

import { canonicalDescriptorJson } from "@/config/descriptor-digest";
import { compareAsciiStrings } from "@/lib/state-store";
import { externalValue } from "@/lib/terminal-text/terminal-text";

import { acceptEvidence, type EvidenceValidationResult, rejectEvidenceField } from "./evidence-rejection";

/** Environment variable carrying the configured trusted-runner Ed25519 public key (PEM) for Probe manifests. */
export const PROBE_TRUSTED_PUBLIC_KEY_ENV = "SPX_VERIFY_PROBE_PUBLIC_KEY";

/** The drive modes a recorded Probe run can execute under; only `spx` carries merge-proof standing. */
export const PROBE_DRIVE_MODE = {
  CALLER: "caller",
  SPX: "spx",
} as const;

export type ProbeDriveMode = (typeof PROBE_DRIVE_MODE)[keyof typeof PROBE_DRIVE_MODE];

/** The eight digest fields of a Probe manifest and its persisted `compositePin`. */
export const PROBE_MANIFEST_FIELD = {
  COMMIT_SHA: "commitSha",
  SKILL_SUBTREE_SHA: "skillSubtreeSha",
  SANDBOX_IMAGE_DIGEST: "sandboxImageDigest",
  HARNESS_BINARY_DIGESTS: "harnessBinaryDigests",
  PROXY_POLICY_DIGEST: "proxyPolicyDigest",
  GRADER_COMMIT_SHA: "graderCommitSha",
  CANARY_BUNDLE_DIGEST: "canaryBundleDigest",
  TRAJECTORY_DIGESTS: "trajectoryDigests",
} as const;

export type ProbeManifestField = (typeof PROBE_MANIFEST_FIELD)[keyof typeof PROBE_MANIFEST_FIELD];

/** All eight composite tuple field names in canonical declaration order. */
export const PROBE_MANIFEST_FIELDS: readonly ProbeManifestField[] = [
  PROBE_MANIFEST_FIELD.COMMIT_SHA,
  PROBE_MANIFEST_FIELD.SKILL_SUBTREE_SHA,
  PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST,
  PROBE_MANIFEST_FIELD.HARNESS_BINARY_DIGESTS,
  PROBE_MANIFEST_FIELD.PROXY_POLICY_DIGEST,
  PROBE_MANIFEST_FIELD.GRADER_COMMIT_SHA,
  PROBE_MANIFEST_FIELD.CANARY_BUNDLE_DIGEST,
  PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS,
] as const;

const PROBE_MANIFEST_FIELD_SET: ReadonlySet<string> = new Set(PROBE_MANIFEST_FIELDS);

/** The eight-digest composite tuple bound by a CI-signed `driveMode: spx` probe manifest and persisted as `compositePin`. */
export interface ProbeCompositePin {
  readonly [PROBE_MANIFEST_FIELD.COMMIT_SHA]: string;
  readonly [PROBE_MANIFEST_FIELD.SKILL_SUBTREE_SHA]: string;
  readonly [PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST]: string;
  readonly [PROBE_MANIFEST_FIELD.HARNESS_BINARY_DIGESTS]: Readonly<Record<string, string>>;
  readonly [PROBE_MANIFEST_FIELD.PROXY_POLICY_DIGEST]: string;
  readonly [PROBE_MANIFEST_FIELD.GRADER_COMMIT_SHA]: string;
  readonly [PROBE_MANIFEST_FIELD.CANARY_BUNDLE_DIGEST]: string;
  readonly [PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS]: Readonly<Record<string, string>>;
}

const COMMIT_SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DIGEST_PATTERN = /^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{64})$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const ED25519_SIGNATURE_BYTES = 64;
const SHA256_PREFIX = "sha256:";
const SHA256_ALGORITHM = "sha256";
const HEX_ENCODING = "hex";
const BASE64_ENCODING = "base64";
const UTF8_ENCODING = "utf8";

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readMatchingString(
  record: Readonly<Record<string, unknown>>,
  field: string,
  pattern: RegExp,
): string | undefined {
  const value = record[field];
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function validateDigestMap(
  value: unknown,
  pathPrefix: readonly string[],
): EvidenceValidationResult<Readonly<Record<string, string>>> {
  if (!isPlainRecord(value)) return rejectEvidenceField(...pathPrefix);
  const keys = Object.keys(value);
  if (keys.length === 0) return rejectEvidenceField(...pathPrefix);
  const sortedKeys = [...keys].sort(compareAsciiStrings);
  const normalized: Record<string, string> = {};
  for (const key of sortedKeys) {
    if (key.trim().length === 0) return rejectEvidenceField(...pathPrefix);
    const entry = value[key];
    if (typeof entry !== "string" || !DIGEST_PATTERN.test(entry)) {
      return rejectEvidenceField(...pathPrefix, externalValue(key));
    }
    normalized[key] = entry;
  }
  return acceptEvidence(normalized);
}

/**
 * Validate an eight-digest `ProbeCompositePin` / manifest object. Rejects any absent, unknown,
 * or malformed field, naming its exact dotted field path relative to `pathPrefix`.
 */
export function validateProbeManifest(
  candidate: unknown,
  ...pathPrefix: readonly string[]
): EvidenceValidationResult<ProbeCompositePin> {
  if (!isPlainRecord(candidate)) return rejectEvidenceField(...pathPrefix);
  for (const key of Object.keys(candidate)) {
    if (!PROBE_MANIFEST_FIELD_SET.has(key)) return rejectEvidenceField(...pathPrefix, externalValue(key));
  }
  const commitSha = readMatchingString(candidate, PROBE_MANIFEST_FIELD.COMMIT_SHA, COMMIT_SHA_PATTERN);
  if (commitSha === undefined) return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.COMMIT_SHA);

  const skillSubtreeSha = readMatchingString(candidate, PROBE_MANIFEST_FIELD.SKILL_SUBTREE_SHA, DIGEST_PATTERN);
  if (skillSubtreeSha === undefined) return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.SKILL_SUBTREE_SHA);

  const sandboxImageDigest = readMatchingString(candidate, PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST, DIGEST_PATTERN);
  if (sandboxImageDigest === undefined) {
    return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST);
  }

  const harnessBinaryDigests = validateDigestMap(
    candidate[PROBE_MANIFEST_FIELD.HARNESS_BINARY_DIGESTS],
    [...pathPrefix, PROBE_MANIFEST_FIELD.HARNESS_BINARY_DIGESTS],
  );
  if (!harnessBinaryDigests.ok) return harnessBinaryDigests;

  const proxyPolicyDigest = readMatchingString(candidate, PROBE_MANIFEST_FIELD.PROXY_POLICY_DIGEST, DIGEST_PATTERN);
  if (proxyPolicyDigest === undefined) {
    return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.PROXY_POLICY_DIGEST);
  }

  const graderCommitSha = readMatchingString(candidate, PROBE_MANIFEST_FIELD.GRADER_COMMIT_SHA, COMMIT_SHA_PATTERN);
  if (graderCommitSha === undefined) return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.GRADER_COMMIT_SHA);

  const canaryBundleDigest = readMatchingString(candidate, PROBE_MANIFEST_FIELD.CANARY_BUNDLE_DIGEST, DIGEST_PATTERN);
  if (canaryBundleDigest === undefined) {
    return rejectEvidenceField(...pathPrefix, PROBE_MANIFEST_FIELD.CANARY_BUNDLE_DIGEST);
  }

  const trajectoryDigests = validateDigestMap(
    candidate[PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS],
    [...pathPrefix, PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS],
  );
  if (!trajectoryDigests.ok) return trajectoryDigests;

  return acceptEvidence({
    [PROBE_MANIFEST_FIELD.COMMIT_SHA]: commitSha,
    [PROBE_MANIFEST_FIELD.SKILL_SUBTREE_SHA]: skillSubtreeSha,
    [PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST]: sandboxImageDigest,
    [PROBE_MANIFEST_FIELD.HARNESS_BINARY_DIGESTS]: harnessBinaryDigests.value,
    [PROBE_MANIFEST_FIELD.PROXY_POLICY_DIGEST]: proxyPolicyDigest,
    [PROBE_MANIFEST_FIELD.GRADER_COMMIT_SHA]: graderCommitSha,
    [PROBE_MANIFEST_FIELD.CANARY_BUNDLE_DIGEST]: canaryBundleDigest,
    [PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS]: trajectoryDigests.value,
  });
}

/** Canonical JSON bytes over which a Probe manifest signature is computed and verified. */
export function canonicalProbeManifestPayload(manifest: ProbeCompositePin): string | undefined {
  const canonical = canonicalDescriptorJson(manifest, "manifest");
  return canonical.ok ? canonical.value : undefined;
}

/** Sign a validated Probe manifest with an Ed25519 private key, returning a base64 signature. */
export function signProbeManifest(manifest: ProbeCompositePin, privateKey: string | KeyObject): string {
  const canonical = canonicalProbeManifestPayload(manifest);
  if (canonical === undefined) throw new Error("Probe manifest is not canonicalizable");
  return sign(null, Buffer.from(canonical, UTF8_ENCODING), privateKey).toString(BASE64_ENCODING);
}

/**
 * Verify a Probe manifest's base64 Ed25519 signature against the configured trusted-runner
 * public key. Fails closed whenever no key is configured or the signature is malformed.
 */
export function verifyProbeManifestSignature(
  manifest: ProbeCompositePin,
  signature: string,
  publicKey: string | KeyObject | undefined,
): boolean {
  if (publicKey === undefined) return false;
  if (typeof publicKey === "string" && publicKey.trim().length === 0) return false;
  if (signature.length === 0 || signature.length % 4 !== 0 || !BASE64_PATTERN.test(signature)) return false;
  const signatureBytes = Buffer.from(signature, BASE64_ENCODING);
  if (signatureBytes.length !== ED25519_SIGNATURE_BYTES) return false;
  const canonical = canonicalProbeManifestPayload(manifest);
  if (canonical === undefined) return false;
  try {
    return verify(null, Buffer.from(canonical, UTF8_ENCODING), publicKey, signatureBytes);
  } catch {
    return false;
  }
}

/** Whether two eight-digest composite pins agree on every digest field and map entry. */
export function sameProbeCompositePin(left: ProbeCompositePin, right: ProbeCompositePin): boolean {
  const leftCanonical = canonicalProbeManifestPayload(left);
  const rightCanonical = canonicalProbeManifestPayload(right);
  return leftCanonical !== undefined && leftCanonical === rightCanonical;
}

/** Whether two optional composite pins agree (both absent, or both present and equal). */
export function sameOptionalProbeCompositePin(
  left: ProbeCompositePin | undefined,
  right: ProbeCompositePin | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return sameProbeCompositePin(left, right);
}

/** Normalize a SHA-256 digest to bare lowercase hex so `sha256:<hex>` and `<hex>` compare equal. */
export function normalizeSha256Digest(digest: string): string {
  return digest.startsWith(SHA256_PREFIX) ? digest.slice(SHA256_PREFIX.length) : digest;
}

/** Compute the `sha256:<hex>` digest of raw artifact bytes. */
export function sha256DigestOfBytes(bytes: Uint8Array): string {
  return `${SHA256_PREFIX}${createHash(SHA256_ALGORITHM).update(bytes).digest(HEX_ENCODING)}`;
}

/** Whether every observed artifact digest agrees with the manifest's bound `trajectoryDigests`. */
export function probeArtifactDigestsMatch(
  manifest: ProbeCompositePin,
  artifactDigests: ReadonlyMap<string, string>,
): boolean {
  const trajectories = manifest[PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS];
  for (const [artifactPath, actualDigest] of artifactDigests) {
    if (!Object.hasOwn(trajectories, artifactPath)) return false;
    if (normalizeSha256Digest(trajectories[artifactPath]) !== normalizeSha256Digest(actualDigest)) return false;
  }
  return true;
}
