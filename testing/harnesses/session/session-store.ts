import { SESSION_FRONT_MATTER_CLOSE, SESSION_FRONT_MATTER_OPEN } from "@/domains/session/create";
import { SESSION_FRONT_MATTER, SESSION_OUTPUT_MARKER, type SessionOutputMarker } from "@/domains/session/types";
import { parse as parseYaml } from "yaml";

export function parseFrontMatter(content: string): Record<string, unknown> {
  if (!content.startsWith(SESSION_FRONT_MATTER_OPEN)) return {};
  const end = content.indexOf(SESSION_FRONT_MATTER_CLOSE, SESSION_FRONT_MATTER_OPEN.length);
  if (end === -1) return {};
  const parsed = parseYaml(content.slice(SESSION_FRONT_MATTER_OPEN.length, end));
  return typeof parsed === "object" && parsed !== null
    ? (parsed as Record<string, unknown>)
    : {};
}

/** The shapes a session file's front matter takes. */
export const SESSION_FRONT_MATTER_SHAPE = {
  /** Every declared key and no other. */
  CANONICAL: "canonical",
  /** A key the current shape does not declare. */
  UNDECLARED_KEY: "undeclared-key",
  /** A declared key left out. */
  MISSING_KEY: "missing-key",
  /** YAML no parser reads. */
  MALFORMED: "malformed",
  /** No front matter. */
  ABSENT: "absent",
} as const;

export type SessionFrontMatterShape = (typeof SESSION_FRONT_MATTER_SHAPE)[keyof typeof SESSION_FRONT_MATTER_SHAPE];

const DECLARED_KEYS: ReadonlySet<string> = new Set(Object.values(SESSION_FRONT_MATTER));
const OPTIONAL_KEYS: ReadonlySet<string> = new Set([
  SESSION_FRONT_MATTER.CREATED_AT,
  SESSION_FRONT_MATTER.AGENT_SESSION_ID,
]);

/** The shape of the front matter the session file content holds. */
export function sessionFrontMatterShape(content: string): SessionFrontMatterShape {
  if (!content.startsWith(SESSION_FRONT_MATTER_OPEN)) return SESSION_FRONT_MATTER_SHAPE.ABSENT;
  let keys: readonly string[];
  try {
    keys = Object.keys(parseFrontMatter(content));
  } catch {
    return SESSION_FRONT_MATTER_SHAPE.MALFORMED;
  }
  if (keys.some((key) => !DECLARED_KEYS.has(key))) return SESSION_FRONT_MATTER_SHAPE.UNDECLARED_KEY;
  const required = [...DECLARED_KEYS].filter((key) => !OPTIONAL_KEYS.has(key));
  return required.every((key) => keys.includes(key))
    ? SESSION_FRONT_MATTER_SHAPE.CANONICAL
    : SESSION_FRONT_MATTER_SHAPE.MISSING_KEY;
}

export function extractSessionMarker(output: string, marker: SessionOutputMarker): string {
  const match = new RegExp(`<${marker}>(.*?)</${marker}>`).exec(output);
  if (!match?.[1]) throw new Error(`No ${marker} tag in session output`);
  return match[1];
}

export function extractSessionFile(output: string): string {
  return extractSessionMarker(output, SESSION_OUTPUT_MARKER.SESSION_FILE);
}
