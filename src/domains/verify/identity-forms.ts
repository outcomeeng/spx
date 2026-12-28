/**
 * The written forms of the identities a verification payload names: a repository, a Change, a
 * commit, a content digest, and a web address.
 *
 * @module domains/verify/identity-forms
 */

/** One owner or repository name: one or more ASCII letters, digits, `-`, `_`, or `.`. */
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

/**
 * The canonical Change identity form `owner/repo#N`: an owner and a repository name, each one or
 * more ASCII letters, digits, `-`, `_`, or `.`, and a positive issue number written without a
 * leading zero.
 */
const CHANGE_IDENTITY_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#[1-9][0-9]*$/;

/** A full commit object name: a SHA-1 or SHA-256 hex digest. */
const COMMIT_IDENTITY_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const SHA256_DIGEST_PATTERN = /^[0-9a-f]{64}$/;

const HTTPS_URL_PATTERN = /^https:\/\/\S+$/;

/** Whether a value names a repository in the `owner/repo` form. */
export function isRepositoryName(value: string): boolean {
  return REPOSITORY_PATTERN.test(value);
}

/** Whether a value is a Change identity in the canonical `owner/repo#N` form. */
export function isVerifyChangeIdentity(value: string): boolean {
  return CHANGE_IDENTITY_PATTERN.test(value);
}

/** Whether a value is a full commit identity. */
export function isCommitIdentity(value: string): boolean {
  return COMMIT_IDENTITY_PATTERN.test(value);
}

/** Whether a value is a SHA-256 digest in 64 lowercase hexadecimal characters. */
export function isSha256Digest(value: string): boolean {
  return SHA256_DIGEST_PATTERN.test(value);
}

/** Whether a value is an `https://` URL. */
export function isHttpsUrl(value: string): boolean {
  return HTTPS_URL_PATTERN.test(value) && URL.canParse(value);
}
