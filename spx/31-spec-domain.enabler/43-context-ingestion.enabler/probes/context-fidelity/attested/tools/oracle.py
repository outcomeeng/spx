#!/usr/bin/env python3
"""Computes the context-fidelity expectations for targets T0..T5 from the tracked tree at HEAD.

Takes no argument. Run it with a run directory under `runs/` as the working directory. It reads
`start.head.txt` in that directory, requires it to equal HEAD, and writes `<id>.expected.json` for
T0 to T5 beside it.

The script runs `git` with fixed argument lists only: `git rev-parse HEAD`, `git ls-tree`, and
`git cat-file --batch`, whose standard input carries the blob identities `git ls-tree` printed.
It never runs `spx`.
"""

import json
import re
import subprocess
from fractions import Fraction
from pathlib import Path

RUN = Path.cwd().resolve()
PROBE = RUN.parent.parent
if RUN.parent.name != "runs" or PROBE.name != "context-fidelity" or PROBE.parent.name != "probes":
    raise SystemExit("run this script with a run directory under the probe's runs/ as the working directory")

GIT_HEAD = ["git", "rev-parse", "HEAD"]
GIT_TREE = ["git", "ls-tree", "-r", "-z", "--full-tree", "HEAD"]
GIT_BLOBS = ["git", "cat-file", "--batch"]

head = subprocess.run(GIT_HEAD, capture_output=True, check=True, cwd=PROBE).stdout.decode("ascii").strip()
if (RUN / "start.head.txt").read_text(encoding="ascii").strip() != head:
    raise SystemExit("start.head.txt differs from HEAD")

ROOT = "spx"
PRODUCT_SPEC = "spx/spx.product.md"

T2 = "spx/31-spec-domain.enabler/43-context-ingestion.enabler/43-target-resolution.enabler"
T3 = "spx/23-spec-tree.domain/48-skill-conformance-oracle.capability"
T4 = "spx/18-state.enabler/32-worktree-topology.enabler"
TARGETS = {
    "t0": None,
    "t1": ["spx"],
    "t2": [T2],
    "t3": [T3],
    "t4": [T4],
    "t5": [T2, T3, T4],
}

KINDS = "enabler|outcome|substrate|capability|domain|interface|surface|variant|product"
NODE_RE = re.compile(r"^(\d+(?:\.\d+)?)-(.+)\.(" + KINDS + r")$")
DEC_RE = re.compile(r"^(\d+(?:\.\d+)?)-(.+)\.(adr|pdr)\.md$")
OPENING = {
    "enabler": "PROVIDES",
    "outcome": "WE BELIEVE THAT",
    "substrate": "SUPPLIES",
    "capability": "PROVIDES",
    "domain": "OWNS",
    "interface": "ADAPTS",
    "surface": "EXPOSES",
}
PRECEDENCE = [
    "target",
    "product",
    "ancestor",
    "sibling",
    "immediate-child",
    "outcome-record",
    "knowledge-index",
    "cited-decision",
    "issue",
]
RANK = {"full": 3, "digest": 2, "reference": 1}
REASON_MODE = {
    "target": "full",
    "product": "full",
    "ancestor": "full",
    "sibling": "digest",
    "immediate-child": "digest",
    "outcome-record": "full",
    "knowledge-index": "reference",
    "cited-decision": "full",
    "issue": "reference",
}


def read_tree():
    """Maps every tracked path under spx/ to its blob identity at HEAD."""
    raw = subprocess.run(GIT_TREE, capture_output=True, check=True, cwd=PROBE).stdout.decode("utf-8")
    blobs = {}
    for record in raw.split("\0"):
        if not record:
            continue
        meta, _, path = record.partition("\t")
        mode, kind, oid = meta.split(" ")
        if kind == "blob" and path.startswith(ROOT + "/"):
            blobs[path] = oid
    return blobs


def read_blobs(oids):
    """Returns the bytes of each blob, fed to one `git cat-file --batch` through standard input."""
    stdin = ("\n".join(oids) + "\n").encode("ascii")
    out = subprocess.run(GIT_BLOBS, input=stdin, capture_output=True, check=True, cwd=PROBE).stdout
    blobs = {}
    pos = 0
    for oid in oids:
        eol = out.index(b"\n", pos)
        _, kind, size = out[pos:eol].decode("ascii").split(" ")
        start = eol + 1
        blobs[oid] = out[start : start + int(size)]
        pos = start + int(size) + 1
    return blobs


TREE = read_tree()
FILES = set(TREE)
NAMES = {}
for p in FILES:
    parts = p.split("/")
    for i in range(1, len(parts)):
        NAMES.setdefault("/".join(parts[:i]), set()).add(parts[i])

MARKDOWN = sorted(set(TREE[p] for p in FILES if p.endswith(".md")))
BLOB_BYTES = read_blobs(MARKDOWN)


def source(path):
    return BLOB_BYTES[TREE[path]].decode("utf-8")


def node_spec(d):
    m = NODE_RE.match(d.rsplit("/", 1)[1])
    slug = m.group(2)
    for cand in (f"{d}/{slug}.spec.md", f"{d}/{slug}.md"):
        if cand in FILES:
            return cand
    return None


def child_nodes(d):
    out = []
    for n in NAMES.get(d, ()):
        m = NODE_RE.match(n)
        if m and f"{d}/{n}" in NAMES and node_spec(f"{d}/{n}"):
            out.append((Fraction(m.group(1)), n))
    return sorted(out)


def decisions(d):
    out = []
    for n in NAMES.get(d, ()):
        m = DEC_RE.match(n)
        if m and f"{d}/{n}" in FILES:
            out.append((Fraction(m.group(1)), n))
    return sorted(out)


def own_spec(d):
    return PRODUCT_SPEC if d == ROOT else node_spec(d)


def issues(d):
    p = f"{d}/ISSUES.md"
    return p if p in FILES else None


def knowledge(d):
    p = f"{d}/knowledge/index.md"
    return p if p in FILES else None


def outcome_record(d):
    if d == ROOT:
        return None
    slug = NODE_RE.match(d.rsplit("/", 1)[1]).group(2)
    p = f"{d}/{slug}.outcome.md"
    return p if p in FILES else None


def is_doc(p):
    return not (p.endswith("/ISSUES.md") or p.endswith("/knowledge/index.md"))


def walk_order():
    order = []

    def walk(d):
        for p in (own_spec(d), issues(d), outcome_record(d), knowledge(d)):
            if p:
                order.append(p)
        merged = [(i, n, "dec") for i, n in decisions(d)] + [
            (i, n, "node") for i, n in child_nodes(d)
        ]
        for i, n, k in sorted(merged, key=lambda x: (x[0], x[1])):
            if k == "dec":
                order.append(f"{d}/{n}")
            else:
                walk(f"{d}/{n}")

    walk(ROOT)
    return order


ORDER = walk_order()
POS = {p: i for i, p in enumerate(ORDER)}

LINK_RE = re.compile(
    r"\[(?:[^\]\\]|\\.)*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)"
)
FENCE_FLAGS = []


def citations(path):
    text = source(path)
    found = []
    fence = False
    for line in text.splitlines():
        if line.lstrip().startswith("```"):
            fence = not fence
        for h in LINK_RE.findall(line):
            if re.match(r"^spx/.+\.(adr|pdr)\.md$", h) and ".." not in h.split("/"):
                if fence:
                    FENCE_FLAGS.append((path, h))
                if h not in found:
                    found.append(h)
    return found


def split_front_matter(text):
    lines = text.splitlines(keepends=True)
    if lines and lines[0].rstrip("\r\n") == "---":
        for i in range(1, len(lines)):
            if lines[i].rstrip("\r\n") == "---":
                return "".join(lines[1:i]), "".join(lines[i + 1 :])
        raise SystemExit("unterminated front matter")
    return None, text


def metadata_for(path):
    if not is_doc(path) or path == PRODUCT_SPEC or DEC_RE.match(path.rsplit("/", 1)[1]):
        return {}
    fm, _ = split_front_matter(source(path))
    if fm:
        m = re.search(r"^malleability:\s*(\S+)\s*$", fm, re.M)
        if m:
            return {"malleability": m.group(1)}
    return {}


def paragraphs(lines):
    """Yields the index of each paragraph's first line and its text; a blank line ends a paragraph."""
    start = None
    for i, ln in enumerate(lines + [""]):
        if ln.strip() == "":
            if start is not None:
                yield start, "".join(lines[start:i])
            start = None
        elif start is None:
            start = i


FENCE_RE = re.compile(r"^ {0,3}(`{3,}(?=[^`]*$)|~{3,})")
RULE_RE = re.compile(r"^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$")
LIST_RE = re.compile(r"^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+|$)")
UNDERLINE_RE = re.compile(r"^ {0,3}(?:=+|-+)[ \t]*$")
TABLE_RULE_RE = re.compile(r"^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$")
LINK_DEFINITION_RE = re.compile(r"^ {0,3}\[[^\]]+\]:[ \t]*\S+")
HTML_TAGS = (
    "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|"
    "fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|"
    "menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|"
    "track|ul"
)
HTML_LINE_RE = re.compile(
    r"^ {0,3}(?:</?(?:" + HTML_TAGS + r")(?=[ \t>]|/>|$)|</?[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[^<>]*)?/?>[ \t]*$)", re.I
)
# HTML blocks that run to their closing text across blank lines.
HTML_SPANS = [
    (re.compile(r"^ {0,3}<(?:script|pre|style|textarea)(?=[ \t>]|$)", re.I), re.compile(r"</(?:script|pre|style|textarea)>", re.I)),
    (re.compile(r"^ {0,3}<!--"), re.compile(r"-->")),
    (re.compile(r"^ {0,3}<\?"), re.compile(r"\?>")),
    (re.compile(r"^ {0,3}<![A-Za-z]"), re.compile(r">")),
    (re.compile(r"^ {0,3}<!\[CDATA\["), re.compile(r"\]\]>")),
]


def cells(line):
    return len(re.split(r"(?<!\\)\|", line.strip().strip("|")))


HEADING_RE = re.compile(r"^ {0,3}#{1,6}(?:[ \t]|$)")
QUOTE_RE = re.compile(r"^ {0,3}>")
INDENTED_CODE_RE = re.compile(r"^(?: {4}| {0,3}\t)")


def bare(line):
    return line.rstrip("\r\n")


def spanning_block_end(lines, i):
    """The line after a fenced or HTML block that opens on line `i` and may hold blank lines, or none."""
    fence = FENCE_RE.match(bare(lines[i]))
    if fence:
        mark = fence.group(1)
        close = re.compile(r"^ {0,3}" + re.escape(mark[0]) + "{" + str(len(mark)) + r",}[ \t]*$")
        return next((j + 1 for j in range(i + 1, len(lines)) if close.match(bare(lines[j]))), len(lines))
    for opens, closes in HTML_SPANS:
        if opens.match(bare(lines[i])):
            return next((j + 1 for j in range(i, len(lines)) if closes.search(lines[j])), len(lines))
    return None


def is_table(lines, i):
    """Whether line `i` is a table's header row, which the delimiter row below it decides."""
    row, rule = bare(lines[i]), bare(lines[i + 1]) if i + 1 < len(lines) else ""
    if "|" not in row + rule or re.match(r"^ {0,3}-[ \t]", rule):
        return False
    return TABLE_RULE_RE.match(rule) is not None and cells(row) == cells(rule)


def interrupts(line):
    """Whether a line ends the paragraph above it without a blank line."""
    patterns = (HEADING_RE, QUOTE_RE, RULE_RE, FENCE_RE, re.compile(r"^ {0,3}(?:[-*+]|1[.)])[ \t]+\S"))
    return any(pattern.match(line) for pattern in patterns)


def read_block(lines, i):
    """Whether the block that starts on line `i` is prose, and the line after it."""
    ln = bare(lines[i])
    end = spanning_block_end(lines, i)
    if end is not None:
        return False, end
    if HEADING_RE.match(ln) or RULE_RE.match(ln) or LINK_DEFINITION_RE.match(ln):
        return False, i + 1
    item = LIST_RE.match(ln)
    if item:
        # A list runs on over blank lines while the lines below stay indented to its content.
        indent, blank = len(item.group(1)) + 1, False
        for j in range(i + 1, len(lines)):
            below = bare(lines[j])
            if below.strip() == "":
                blank = True
            elif len(below) - len(below.lstrip(" ")) >= indent:
                blank = False
            elif blank or (interrupts(below) and not LIST_RE.match(below)):
                return False, j
        return False, len(lines)
    quote, html = QUOTE_RE.match(ln), HTML_LINE_RE.match(ln)
    prose = not (quote or html or INDENTED_CODE_RE.match(ln) or is_table(lines, i))
    for j in range(i + 1, len(lines)):
        below = bare(lines[j])
        if below.strip() == "":
            return prose, j
        if prose and UNDERLINE_RE.match(below):
            return False, j + 1
        if not html and interrupts(below) and not (quote and QUOTE_RE.match(below)):
            return prose, j
    return prose, len(lines)


def decision_statement(lines):
    """The first paragraph after the decision's title that starts as prose in Markdown."""
    starts = dict(paragraphs(lines))
    i = next((start for start, text in starts.items() if text.startswith("# ")), None)
    if i is None:
        return None
    i += 1
    while i < len(lines):
        if lines[i].strip() == "":
            i += 1
            continue
        prose, end = read_block(lines, i)
        if prose and i in starts:
            return starts[i]
        i = end
    return None


def node_opening(lines, keyword):
    """The first paragraph whose first line that opens no definition opens with the kind's keyword."""
    for _, text in paragraphs(lines):
        first = next((ln for ln in text.splitlines(keepends=True) if not ln.startswith("DEFINES ")), "")
        if first.startswith(keyword + " "):
            return text
    return None


def digest_for(path):
    _, body = split_front_matter(source(path))
    lines = body.splitlines(keepends=True)
    if DEC_RE.match(path.rsplit("/", 1)[1]):
        digest = decision_statement(lines)
    else:
        kind = NODE_RE.match(path.rsplit("/", 2)[1]).group(3)
        digest = node_opening(lines, OPENING[kind])
    if digest is None:
        raise SystemExit(f"no opening or decision statement for {path}")
    return digest


def content_for(path, mode):
    if mode == "reference":
        return None
    if mode == "full":
        return split_front_matter(source(path))[1]
    return digest_for(path)


def structural_targeted(target):
    """path -> list of reasons for one explicit target."""
    sel = {}

    def add(p, reason):
        if p:
            sel.setdefault(p, []).append(reason)

    segs = target.split("/")
    chain = [ROOT]
    for i in range(2, len(segs) + 1):
        chain.append("/".join(segs[:i]))
    k = len(chain) - 1
    root_target = k == 0
    add(PRODUCT_SPEC, "target" if root_target else "product")
    for i, d in enumerate(chain):
        add(issues(d), "issue")
        if i >= 1:
            add(node_spec(d), "target" if i == k else "ancestor")
            parent = chain[i - 1]
            for _, n in child_nodes(parent):
                if f"{parent}/{n}" != d:
                    add(node_spec(f"{parent}/{n}"), "sibling")
        if i == k:
            for _, n in decisions(d):
                add(f"{d}/{n}", "target")
            for _, n in child_nodes(d):
                add(node_spec(f"{d}/{n}"), "immediate-child")
            add(outcome_record(d), "outcome-record")
            add(knowledge(d), "knowledge-index")
        else:
            nxt = NODE_RE.match(chain[i + 1].rsplit("/", 1)[1])
            limit = Fraction(nxt.group(1))
            for idx, n in decisions(d):
                if idx < limit:
                    add(f"{d}/{n}", "product" if i == 0 else "ancestor")
    return sel


def pick(reasons):
    reason = min(reasons, key=PRECEDENCE.index)
    mode = max((REASON_MODE[r] for r in reasons), key=RANK.get)
    return reason, mode


ERRORS = []


def select(target):
    struct = structural_targeted(target)
    docs = [p for p in struct if is_doc(p)]
    seen = set(docs)
    queue = list(docs)
    cited_only = []
    while queue:
        d = queue.pop(0)
        for h in citations(d):
            if h not in FILES:
                ERRORS.append((h, d))
                continue
            if h not in seen:
                seen.add(h)
                cited_only.append(h)
                queue.append(h)
    result = {}
    for p, reasons in struct.items():
        result[p] = pick(reasons)
    for p in cited_only:
        result[p] = ("cited-decision", "full")
    return result


def targetless():
    result = {}
    result[PRODUCT_SPEC] = ("product", "full")
    p = issues(ROOT)
    if p:
        result[p] = ("issue", "reference")
    for _, n in decisions(ROOT):
        result[f"{ROOT}/{n}"] = ("product", "digest")
    for _, n1 in child_nodes(ROOT):
        d1 = f"{ROOT}/{n1}"
        result[node_spec(d1)] = ("sibling", "digest")
        if issues(d1):
            result[issues(d1)] = ("issue", "reference")
        for _, n in decisions(d1):
            result[f"{d1}/{n}"] = ("product", "digest")
        for _, n2 in child_nodes(d1):
            d2 = f"{d1}/{n2}"
            result[node_spec(d2)] = ("sibling", "digest")
            if issues(d2):
                result[issues(d2)] = ("issue", "reference")
            for _, n in decisions(d2):
                result[f"{d2}/{n}"] = ("product", "digest")
    return result


def canonical(t):
    return "spx/" if t == "spx" else t


def position(p, union_struct_paths):
    return (0, POS[p]) if p in union_struct_paths else (1, p)


def build(tid):
    targets = TARGETS[tid]
    if targets is None:
        sel = targetless()
        paths = sorted(sel, key=lambda p: POS[p])
        out = []
        for p in paths:
            reason, mode = sel[p]
            e = {"path": p, "mode": mode}
            if mode != "reference":
                e["metadata"] = metadata_for(p)
                e["content"] = content_for(p, mode)
            out.append(e)
        return out
    per = {t: select(t) for t in targets}
    struct_union = set()
    for t in targets:
        for p, reasons in structural_targeted(t).items():
            struct_union.add(p)
    all_paths = set()
    for t in targets:
        all_paths |= set(per[t])
    ordered = sorted(all_paths, key=lambda p: position(p, struct_union))
    sel_docs = [p for p in ordered if is_doc(p)]
    out = []
    for p in ordered:
        mode = max((per[t][p][1] for t in targets if p in per[t]), key=RANK.get)
        selections = []
        for t in sorted(targets, key=canonical):
            if p in per[t]:
                selections.append({"target": canonical(t), "reason": per[t][p][0]})
        e = {"path": p, "mode": mode, "selections": selections}
        if any(s["reason"] == "cited-decision" for s in selections):
            e["citedBy"] = [d for d in sel_docs if p in citations(d)]
        if mode != "reference":
            e["metadata"] = metadata_for(p)
            e["content"] = content_for(p, mode)
        out.append(e)
    return out


def main():
    summary = {}
    for tid in TARGETS:
        entries = build(tid)
        with open(RUN / f"{tid}.expected.json", "w", encoding="utf-8") as f:
            json.dump(entries, f, indent=2, ensure_ascii=False)
            f.write("\n")
        summary[tid] = len(entries)
    print(json.dumps(summary))
    if ERRORS:
        print("UNRESOLVED CITATIONS:", ERRORS)
    if FENCE_FLAGS:
        print("CITATIONS INSIDE FENCES:", sorted(set(FENCE_FLAGS)))


if __name__ == "__main__":
    main()
