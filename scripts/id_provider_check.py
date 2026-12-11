"""Read-only check: which ID provider does a site's player numbering come from? For each ID column in Cricsheet's
register (people.csv: key_cricinfo, key_cricbuzz, key_opta, ...), counts how many of the site's (name, id) pairs find
a register entry with that id in that column, and how many of those have the same surname.

    python3 scripts/id_provider_check.py <pairs.csv: slug,id> <people.csv>
"""
import csv
import re
import sys
import unicodedata

pairs = [(s, i.strip()) for s, i in csv.reader(open(sys.argv[1], encoding="utf-8")) if i.strip()]
rows = list(csv.DictReader(open(sys.argv[2], encoding="utf-8")))
keys = [k for k in rows[0] if k.startswith("key_")]
print(f"register: {len(rows)} people; site sample: {len(pairs)} players")


def words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z ]", " ", s.replace("-", " ")).split()


for k in keys:
    by = {}
    for r in rows:
        if r.get(k):
            by.setdefault(r[k].strip(), r)
    hit = same = 0
    examples = []
    for slug, i in pairs:
        r = by.get(i)
        if not r:
            continue
        hit += 1
        site, reg = words(slug), words(r.get("unique_name") or r["name"]) + words(r["name"])
        if site and reg and site[-1] in reg:
            same += 1
            if len(examples) < 3:
                examples.append(f"{slug} {i} = {r['name']}")
    print(f"{k:22} {sum(1 for r in rows if r.get(k)):6} people with it | id found {hit:3}/{len(pairs)} | same surname {same:3}"
          + (f" | e.g. {'; '.join(examples)}" if examples else ""))
