#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 ave
# SPDX-License-Identifier: MIT OR EUPL-1.2

"""Build src/lib/tickets/hzpp/routes.json from zuegli's HŽPP route table.

An HŽPP ticket names the way it is valid by a route number. zuegli keeps
the table that maps a route number to the stations it runs via, as UIC
codes, in main/hzpp/codes/routes.json. That file is EUPL-1.2 like the rest
of zuegli, so the table built from it is EUPL-1.2 too; see LICENSE.md.

What is kept is the route number and its stations, in the order zuegli has
them. Routes with no stations are left out, since the ticket view shows the
number for a route it cannot name either way.

Usage:
    python scripts/build-hzpp-routes.py [path/to/routes.json]

With no path the file is fetched from zuegli's repository.
"""
import json
import pathlib
import sys

from tablegen import fetch, write_table

REPO = pathlib.Path(__file__).parent.parent
OUT = REPO / "src" / "lib" / "tickets" / "hzpp" / "routes.json"

URL = (
    "https://raw.githubusercontent.com/TheEnbyperor/zuegli/root/"
    "main/hzpp/codes/routes.json"
)

NOTE = (
    "HŽPP route numbers and the UIC codes of the stations each runs via, "
    "from zuegli (https://github.com/TheEnbyperor/zuegli, "
    "main/hzpp/codes/routes.json), which is EUPL-1.2, so this table is "
    "EUPL-1.2 as well; see LICENSE.md. Rebuilt by "
    "scripts/build-hzpp-routes.py; do not edit by hand, put corrections in "
    "src/lib/tickets/hzpp/routes.ts."
)


def main() -> int:
    try:
        if len(sys.argv) > 1:
            raw = pathlib.Path(sys.argv[1]).read_bytes()
        else:
            raw = fetch(URL)
        source = json.loads(raw)
    except Exception as exc:  # noqa: BLE001 - say what failed and stop
        print(f"could not read the route table: {exc}", file=sys.stderr)
        return 1

    if not isinstance(source, dict):
        print("unexpected payload: expected an object of routes", file=sys.stderr)
        return 1

    routes: dict[str, list[int]] = {}
    for number, stations in source.items():
        if not number.isdigit() or not isinstance(stations, list):
            continue
        codes = [s for s in stations if isinstance(s, int) and 7800000 <= s < 7900000]
        if len(codes) != len(stations):
            print(f"route {number} holds something other than Croatian UIC codes", file=sys.stderr)
            return 1
        if codes:
            routes[str(int(number))] = codes

    # A sanity floor: the table has thousands of routes, so a handful means
    # the source changed shape rather than the network shrinking.
    if len(routes) < 1000:
        print(f"only {len(routes)} routes, refusing to write", file=sys.stderr)
        return 1

    table = {"_note": NOTE, "routes": {k: routes[k] for k in sorted(routes, key=int)}}
    write_table(OUT, table, compact=True)
    print(f"wrote {OUT.relative_to(REPO)} with {len(routes)} routes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
