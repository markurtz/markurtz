"""Build the ACLC viewer's plan.json from a plan folder of ACLC markdown."""
import json, os, re, sys

PLAN = sys.argv[1]
OUT = sys.argv[2]
KIND = {"statement": "S", "decision": "D", "question": "Q", "left-out": "X", "check": "V", "concern": "R", "example": "E"}
NODE_RE = re.compile(r"^(\s*)- (N-\d+) \{([^}]*)\}: ?(.*)$")
HEAD_RE = re.compile(r"^(#+) (N-\d+) \{([^}]*)\}: ?(.*)$")


def props(s):
    parts = s.split()
    t = parts[0] if parts else ""
    p = {}
    flags = []
    for x in parts[1:]:
        if "=" in x:
            k, v = x.split("=", 1)
            p[k] = v
        else:
            flags.append(x)
    return t, p, flags


def read(f):
    return open(os.path.join(PLAN, f), encoding="utf-8").read()


files = ["index.md", "foundation.md", "public-site.md", "content-media.md", "pages-components.md", "art-sharing-api.md", "release.md", "context.md", "inputs.md", "history.md"]
files = [f for f in files if os.path.exists(os.path.join(PLAN, f))]
files += sorted(f for f in os.listdir(PLAN) if f.endswith(".md") and f not in files)

refs, facts, inputs, input_order, rounds = {}, {}, {}, [], []
src_n = 0
# ---- sources: context.md and inputs.md
for f in ("context.md", "inputs.md"):
    if f not in files:
        continue
    g = "your-inputs" if f == "inputs.md" else "sources"
    cur = None
    rnd = None
    lines = read(f).split("\n")
    i = 0
    while i < len(lines):
        line = lines[i]
        m = HEAD_RE.match(line)
        if m and props(m.group(3))[0] == "source":
            src_n += 1
            cur = m.group(2)
            note = ""
            if i + 1 < len(lines) and lines[i + 1].startswith("> "):
                note = lines[i + 1][2:]
            refs[cur] = {"id": cur, "n": str(src_n), "l": m.group(4), "u": "", "note": note, "raw": "", "used": [], "g": g, "facts": []}
        elif line.startswith("## Round"):
            rnd = line[3:].strip()
            rounds.append(rnd)
            cur = None
        elif cur and line.startswith("- link:"):
            u = line.split(":", 1)[1].strip().strip("<>")
            refs[cur]["u"] = u if u.startswith("https://") else ""
            if not u.startswith("https://"):
                refs[cur]["note"] += " (" + u + ")"
        else:
            m = NODE_RE.match(line)
            if m:
                t, p, _ = props(m.group(3))
                if t == "fact" and cur:
                    facts[m.group(2)] = {"id": m.group(2), "text": m.group(4), "src": cur, "used": []}
                    refs[cur]["facts"].append(m.group(2))
                elif t == "input":
                    iid = m.group(2)
                    kind = ([x for x in m.group(3).split()[1:] if "=" not in x] or ["answer"])[0]
                    used = []
                    j = i + 1
                    while j < len(lines) and lines[j].startswith("  "):
                        mm = re.match(r"\s*- used: (.*)", lines[j])
                        if mm:
                            used = re.findall(r"N-\d+", mm.group(1))
                        j += 1
                    inputs[iid] = {"id": iid, "kind": kind, "on": p.get("on", ""), "was": "", "quote": "", "to": None, "text": m.group(4), "round": rnd or "Round 1", "reply": "", "used": used}
                    input_order.append(iid)
        i += 1
refs["inputs"] = {"id": "inputs", "n": "in", "l": "Your inputs on this page", "u": "", "note": "Every answer, changed decision, rewrite, comment, thumb and note you make on the page, by round. Each is a node, and the lines it changed link back to it.", "raw": "", "used": [], "g": "your-inputs", "facts": []}

# ---- units
nodes, order, levels_by_file = {}, [], {}
BUDGET = {"large": (700, 980)}


def link_fix(s):
    return re.sub(r"\]\(([\w-]+)\.md\)", lambda m: "](#" + ("root" if m.group(1) == "index" else m.group(1)) + ")", s)


def parse_unit(f, level, num, parent):
    lines = read(f).split("\n")
    m = HEAD_RE.match(lines[0])
    nid, title = m.group(2), m.group(4)
    t, p, _ = props(m.group(3))
    lid = "root" if f == "index.md" else f[:-3]
    L = {"level": level, "num": num, "title": title, "id": lid, "nid": nid, "file": f, "pass": "proven", "summary": "", "fields": {}, "viz": [],
         "details": [], "verification": [], "examples": [], "children": [], "parts": [], "parent": parent, "pending": False, "words": 0,
         "budget": 700, "hard": 980, "counts": {}, "lede": ""}
    if len(lines) > 1 and lines[1].startswith("> "):
        L["summary"] = lines[1][2:]
    part, grp, field, node, sub = None, None, None, None, None
    unit_children = []
    i = 2
    while i < len(lines):
        line = lines[i]
        if line.startswith("## "):
            part = line[3:].strip().lower()
            grp = None
            node = None
            if part not in ("units",):
                L["parts"].append(part)
        elif part is None and line.strip() and not line.startswith("#"):
            L["lede"] = (L["lede"] + " " + line.strip()).strip()
        elif part == "overview":
            mm = re.match(r"\*\*(Goal|Scope|Out of scope|Related)\*\*", line)
            fm = re.match(r"\*\*Figure: (.*)\*\*", line)
            if mm:
                field = mm.group(1)
                L["fields"][field] = []
            elif fm:
                title_f = fm.group(1)
                im = re.match(r"!\[[^\]]*\]\(([^)]+)\)", lines[i + 1])
                path = im.group(1)
                svg = open(os.path.join(PLAN, path), encoding="utf-8").read()
                L["viz"].append({"type": "svg", "title": title_f, "file": path, "svg": svg})
                i += 1
                field = None
            elif line.startswith("- ") and field:
                L["fields"][field].append(link_fix(line[2:]))
        elif part in ("details", "verification", "examples"):
            if line.startswith("### "):
                grp = {"name": line[4:].strip(), "nodes": []}
                L[part].append(grp)
                node = None
                continue_ = True
            else:
                m = NODE_RE.match(line)
                if m and not m.group(1):
                    t, pp, flags = props(m.group(3))
                    k = KIND[t]
                    text = m.group(4)
                    n = {"id": m.group(2), "kind": k, "type": t, "level": lid, "part": part, "group": grp["name"], "text": text, "why": "", "frm": [],
                         "opts": [], "scen": [], "note": "", "fix": "", "merged": [], "body": [], "open": "open" in flags, "by": pp.get("by", ""),
                         "check": (flags[0] if t == "check" and flags else ""), "run": pp.get("run", ""), "ctype": (flags[0] if t == "concern" and flags else ""),
                         "labels": [], "pass": "proven", "used": [], "isNew": False, "diff": None}
                    if k in "DQ":
                        sm = re.match(r"^(.*?)\*\*(.+?)\*\*(.*)$", text)
                        if sm:
                            n["pre"], n["slot"], n["post"] = sm.group(1), sm.group(2), sm.group(3)
                        else:
                            n["pre"], n["slot"], n["post"] = text, "", ""
                        n["writein"] = ""
                    nodes[n["id"]] = n
                    order.append(n["id"])
                    grp["nodes"].append(n["id"])
                    node = n
                elif node and line.startswith("  "):
                    s = line.strip()
                    om = re.match(r"- \[( |x)\] \*\*(.+?)\.?\*\*\s*(\(recommended\))?\s*(.*)$", s)
                    if om:
                        chosen = om.group(1) == "x"
                        lab = om.group(2).rstrip(".")
                        if chosen and node.get("slot"):
                            lab = node["slot"]
                        node["opts"].append({"l": lab, "d": om.group(4).replace("`", ""), "rec": bool(om.group(3)), "chosen": chosen})
                    elif s.startswith("- why:"):
                        node["why"] = s[6:].strip()
                    elif s.startswith("- fix:"):
                        node["fix"] = s[6:].strip()
                    elif s.startswith("- scenario:"):
                        node["scen"].append(s[11:].strip())
                    elif s.startswith("- from "):
                        fm = re.match(r"- from (N-\d+):?\s*(.*)$", s)
                        node["frm"].append({"k": fm.group(1), "note": fm.group(2), "t": "?"})
                    elif s.startswith("| "):
                        node["body"].append(s[2:])
                    elif line.startswith("  | "):
                        node["body"].append(line[4:])
        elif part == "units":
            m = NODE_RE.match(line)
            if m:
                t, pp, flags = props(m.group(3))
                lk = re.match(r"\[(.+?)\]\((.+?)\)", m.group(4))
                if lk:
                    unit_children.append(("file", lk.group(2), m.group(2)))
                else:
                    tt, _, rest = m.group(4).partition(". ")
                    unit_children.append(("pending", tt, m.group(2), rest))
        i += 1
    if not L["summary"]:
        L["summary"] = L["lede"]
    return L, unit_children


root, kids = parse_unit("index.md", 1, "", "")
levels = [root]
for idx, k in enumerate(kids, 1):
    L, sub = parse_unit(k[1], 2, str(idx), root["id"])
    for j, s in enumerate(sub, 1):
        if s[0] == "file":
            C, _ = parse_unit(s[1], 3, f"{idx}.{j}", L["id"])
            L["children"].append(C)
        elif s[0] == "pending":
            L["children"].append({"level": 3, "num": f"{idx}.{j}", "title": s[1], "id": s[2], "nid": s[2], "file": k[1], "pass": "outline", "summary": s[3],
                                  "fields": {}, "viz": [], "details": [], "verification": [], "examples": [], "children": [], "parts": [], "parent": L["id"],
                                  "pending": True, "words": 0, "budget": 700, "hard": 980, "counts": {}})
    levels.append(L)

# ---- resolve link types and used
for n in nodes.values():
    for e in n["frm"]:
        k = e["k"]
        if k in nodes:
            e["t"] = "node"; nodes[k]["used"].append(n["id"])
        elif k in facts:
            e["t"] = "src"; e["fact"] = k; e["k"] = facts[k]["src"]; facts[k]["used"].append(n["id"]); refs[facts[k]["src"]]["used"].append(n["id"])
        elif k in refs:
            e["t"] = "src"; refs[k]["used"].append(n["id"])
        elif k in inputs:
            e["t"] = "inp"
        else:
            e["t"] = "src"; print("unresolved", n["id"], k, file=sys.stderr)
    for x in n["frm"]:
        if x["t"] == "src" and x["k"] not in refs:
            print("bad src", n["id"], x, file=sys.stderr)
for iid, x in inputs.items():
    for u in x["used"]:
        if u in nodes:
            nodes[u]["frm"].insert(0, {"k": iid, "note": "Your answer.", "t": "inp"})

alias = {}
history = []
if "history.md" in files:
    draft = ""
    for line in read("history.md").split("\n"):
        if line.startswith("## Draft"):
            draft = line[3:].strip()
        m = re.match(r"- (N-\d+) -> (N-\d+): (.*)", line)
        if m:
            alias[m.group(1)] = m.group(2)
            history.append({"what": "renumber", "old": m.group(1), "id": m.group(2), "note": m.group(3), "draft": draft})
        m = re.match(r"- remove (N-[\d, N-]+): (.*)", line)
        if m:
            for x in re.findall(r"N-\d+", m.group(1)):
                history.append({"what": "remove", "old": x, "id": "", "note": m.group(2), "draft": draft})


def words(L):
    w = len(L["summary"].split())
    for v in L["fields"].values():
        w += sum(len(b.split()) for b in v)
    for part in ("details", "verification"):
        for g in L[part]:
            if g["name"] == "Concerns":
                continue
            for nid in g["nodes"]:
                w += len(nodes[nid]["text"].split())
    return w


for L in [x for l in levels for x in [l, *[c for c in l["children"] if not c["pending"]]]]:
    ids = [i for p in ("details", "verification", "examples") for g in L[p] for i in g["nodes"]]
    ks = [nodes[i] for i in ids]
    L["counts"] = {"open": sum(1 for n in ks if n["open"]), "decided": sum(1 for n in ks if n["kind"] in "DQ" and not n["open"]),
                   "statements": sum(1 for n in ks if n["kind"] == "S"), "checks": sum(1 for n in ks if n["kind"] == "V"),
                   "examples": sum(1 for n in ks if n["kind"] == "E"), "concerns": sum(1 for n in ks if n["kind"] == "R")}
    L["words"] = words(L)

all_ids = [int(x[2:]) for x in list(nodes) + list(refs)[:-1] + list(facts) + list(inputs) if x.startswith("N-")]
summary = root.pop("lede")
for L in levels[1:]:
    L.pop("lede", None)
    for c in L["children"]:
        c.pop("lede", None)
D = {"title": root["title"], "lede": root["summary"], "summary": summary, "size": "large", "levels": levels, "nodes": nodes, "order": order,
     "refs": refs, "inputs": inputs, "inputOrder": input_order, "rounds": list(reversed(rounds)), "alias": alias,
     "files": [{"path": f, "text": read(f)} for f in files], "facts": facts, "history": history, "summaryWords": len(summary.split()),
     "summaryBudget": 120, "prevDraft": 1, "checks": {}, "warnings": [], "budgetCheck": "", "maxId": max(all_ids)}
json.dump(D, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
print("nodes", len(nodes), "refs", len(refs), "facts", len(facts), "inputs", len(inputs), "levels", [(l["id"], l["words"]) for l in levels])
