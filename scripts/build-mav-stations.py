#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 ave
# SPDX-License-Identifier: MIT OR EUPL-1.2

"""Build src/lib/tickets/mav/stations.json from Wikidata.

From version 5 a MÁV barcode numbers its stations in MÁV's own space rather
than by UIC code. That is the station id the utas.hu journey planner uses,
which Wikidata records as property P11451, "utas.hu ID", on the station's
item. Wikidata is CC0, so the table carries no obligation; the note says
where it came from all the same.

The name is the item's Hungarian label, falling back to another language
where there is none. The labels end in what kind of stop the place is,
"vasútállomás" or "megállóhely", which a ticket does not print, so that word
is taken off; "pályaudvar" is part of a name like Budapest-Nyugati
pályaudvar and stays. Ids that are not plain numbers belong to other kinds
of stop and are left out, and an id two items claim is left out rather than
settled by a guess.

Usage:
    python scripts/build-mav-stations.py
"""
import json
import pathlib
import sys
import urllib.parse

from tablegen import clean, fetch, write_table

REPO = pathlib.Path(__file__).parent.parent
OUT = REPO / "src" / "lib" / "tickets" / "mav" / "stations.json"

ENDPOINT = "https://query.wikidata.org/sparql"

QUERY = """
SELECT ?item ?id ?itemLabel WHERE {
  ?item wdt:P11451 ?id .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "hu,mul,en,de". }
}
"""

NOTE = (
    "MÁV station names by the station id version 5 and later MÁV barcodes "
    "carry, which is the utas.hu id. From Wikidata (property P11451, "
    "https://www.wikidata.org/wiki/Property:P11451), which is CC0. Rebuilt by "
    "scripts/build-mav-stations.py; do not edit by hand, put corrections in "
    "src/lib/tickets/mav/stations.ts."
)

SUFFIXES = (" vasútállomás", " megállóhely")


def name_of(label: str) -> str:
    label = clean(label)
    for suffix in SUFFIXES:
        if label.endswith(suffix):
            return label[: -len(suffix)]
    return label


def main() -> int:
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": QUERY, "format": "json"})
    try:
        rows = json.loads(fetch(url))["results"]["bindings"]
    except Exception as exc:  # noqa: BLE001 - say what failed and stop
        print(f"could not query Wikidata: {exc}", file=sys.stderr)
        return 1

    claims: dict[str, dict[str, str]] = {}
    for row in rows:
        sid = row["id"]["value"].strip()
        item = row["item"]["value"].rsplit("/", 1)[-1]
        label = row.get("itemLabel", {}).get("value", "")
        # the label service answers with the item id where there is no label
        if not sid.isdigit() or not label or label == item:
            continue
        claims.setdefault(str(int(sid)), {})[item] = name_of(label)

    names: dict[str, str] = {}
    for sid, items in claims.items():
        if len(items) == 1:
            names[sid] = next(iter(items.values()))
        else:
            print(f"id {sid} is claimed by {', '.join(sorted(items))}, left out", file=sys.stderr)

    # A sanity floor: Wikidata has held the id for most of the network's
    # stations, so a handful means the query or the property changed.
    if len(names) < 500:
        print(f"only {len(names)} stations, refusing to write", file=sys.stderr)
        return 1

    table = {"_note": NOTE, "stations": {k: names[k] for k in sorted(names, key=int)}}
    write_table(OUT, table)
    print(f"wrote {OUT.relative_to(REPO)} with {len(names)} stations")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
