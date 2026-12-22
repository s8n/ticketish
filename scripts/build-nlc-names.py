#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 ave
# SPDX-License-Identifier: MIT OR EUPL-1.2

"""Build the RSP6 name tables from the RDG/National Rail fares feed.

UK RSP6 tickets identify stations by NLC code only. The fares feed's .LOC
file maps those codes to names (record type RL for locations, RG for groups
such as "London Zones 1-2"), written to src/lib/tickets/rsp/nlc.json.

The same feed names the other codes a ticket carries, and those go to
src/lib/tickets/rsp/fares.json:

  ticketTypes  the fare label, the three character ticket code, from .TTY
  routes       the five digit route code, from the route records of .RTE
  discounts    the three digit status code, from .DIS

The record positions are those of planarnetwork's dtd2mysql, whose
libs/dtd-schema/src/fares/file/TTY.ts, RTE.ts and DIS.ts lay out the three
files field by field; zuegli's main/rsp/tasks.py reads the .RTE route
records at the same positions. Both are facts about the feed rather than
code taken from either. A table that comes out nearly empty means the feed
has moved under those positions, so the one already committed is kept and a
warning printed rather than the table being dropped.

Only records valid on the build date are kept.

The feed needs a free National Rail Open Data account; credentials come from
the NR_USERNAME and NR_PASSWORD environment variables (repo secrets in CI).

Usage:
    NR_USERNAME=... NR_PASSWORD=... python scripts/build-nlc-names.py
"""
import datetime
import io
import json
import os
import pathlib
import re
import sys
import urllib.parse
import urllib.request
import zipfile

from tablegen import write_table

REPO = pathlib.Path(__file__).parent.parent
OUT = REPO / "src" / "lib" / "tickets" / "rsp" / "nlc.json"
FARES_OUT = REPO / "src" / "lib" / "tickets" / "rsp" / "fares.json"

AUTH_URL = "https://opendata.nationalrail.co.uk/authenticate"

NOTE = (
    "UK location names by NLC code, from the .LOC file of the RDG / National "
    "Rail fares feed, which is published to National Rail Open Data account "
    "holders under the licence agreement that comes with the account. Rebuilt "
    "by scripts/build-nlc-names.py; do not edit by hand."
)
FARES_NOTE = (
    "UK ticket type, route and status discount names by code, from the .TTY, "
    ".RTE and .DIS files of the RDG / National Rail fares feed, which is "
    "published to National Rail Open Data account holders under the licence "
    "agreement that comes with the account. Rebuilt by "
    "scripts/build-nlc-names.py; do not edit by hand."
)

# The fewest entries a table can have and still be taken as parsed: fewer
# means the positions are wrong for this feed, and the committed one is kept.
MIN_ENTRIES = {"ticketTypes": 100, "routes": 100, "discounts": 5}

FARES_URL = "https://opendata.nationalrail.co.uk/api/staticfeeds/2.0/fares"

# Words that should stay upper case when title casing station names.
KEEP_UPPER = {
    "DLR", "HS1", "IOW", "TFL", "UK", "NLC", "CIV", "RTC", "PTE", "BR",
    "NE", "NW", "SE", "SW", "N", "S", "E", "W",
}


def title_case(name: str) -> str:
    """Title case each word, and each part of one joined by punctuation:
    "OFF-PEAK" becomes "Off-Peak" and "ST MARY'S" "St Mary's". Words with a
    digit in them are codes, and stay as they are with the KEEP_UPPER ones."""

    def run(match: re.Match) -> str:
        return match[0] if match[0] in KEEP_UPPER else match[0].capitalize()

    def word(text: str) -> str:
        if any(ch.isdigit() for ch in text):
            return text
        # a possessive S belongs to the word before it, O'Hare is two
        return re.sub(r"[A-Z]+(?:'S\b)?", run, text)

    return " ".join(word(w) for w in name.split())


def fetch_fares() -> bytes:
    username = os.environ.get("NR_USERNAME")
    password = os.environ.get("NR_PASSWORD")
    if not username or not password:
        print("NR_USERNAME / NR_PASSWORD are not set; skipping NLC rebuild.")
        sys.exit(0)

    body = urllib.parse.urlencode({"username": username, "password": password}).encode()
    req = urllib.request.Request(AUTH_URL, data=body, method="POST")
    with urllib.request.urlopen(req, timeout=120) as r:
        token = json.load(r)["token"]

    req = urllib.request.Request(FARES_URL, headers={"X-Auth-Token": token})
    with urllib.request.urlopen(req, timeout=900) as r:
        return r.read()


def member(zf: zipfile.ZipFile, extension: str) -> str | None:
    """The feed file with this extension, such as ".TTY", if there is one."""
    return next((n for n in zf.namelist() if n.upper().endswith(extension)), None)


def lines(zf: zipfile.ZipFile, extension: str):
    """The data lines of one feed file, without the "/" comment lines."""
    name = member(zf, extension)
    if name is None:
        return
    with zf.open(name) as f:
        for raw in f:
            line = raw.decode("latin-1").rstrip("\r\n")
            if line and not line.startswith("/"):
                yield line


def current(end: str, start: str, today: datetime.date) -> bool:
    """Whether a record's ddmmyyyy end and start dates take in today."""
    try:
        end_date = datetime.datetime.strptime(end, "%d%m%Y").date()
        start_date = datetime.datetime.strptime(start, "%d%m%Y").date()
    except ValueError:
        return False
    return start_date <= today <= end_date


def parse_tty(zf: zipfile.ZipFile, today: datetime.date) -> dict:
    """Ticket code -> description, from the .TTY ticket type records.

    Update marker, ticket code (3), end, start and quote dates (8 each),
    description (15).
    """
    out = {}
    for line in lines(zf, ".TTY"):
        code = line[1:4].strip()
        name = line[28:43].strip()
        if code and name and current(line[4:12], line[12:20], today):
            out[code] = title_case(name)
    return out


def parse_rte(zf: zipfile.ZipFile, today: datetime.date) -> dict:
    """Route code -> description, from the R records of the .RTE file.

    Update marker, record type, route code (5), end, start and quote dates
    (8 each), description (16). The L records list the locations a route
    takes in or leaves out, which a name does not need.
    """
    out = {}
    for line in lines(zf, ".RTE"):
        if line[1:2] != "R":
            continue
        code = line[2:7].strip()
        name = line[31:47].strip()
        if code.isdigit() and name and current(line[7:15], line[15:23], today):
            out[code.zfill(5)] = title_case(name)
    return out


def parse_dis(zf: zipfile.ZipFile, today: datetime.date) -> dict:
    """Status code -> description, from the S records of the .DIS file."""
    out = {}
    for line in lines(zf, ".DIS"):
        if line[0:1] != "S":
            continue
        code = line[1:4].strip()
        name = line[25:30].strip()
        if code.isdigit() and name and current(line[4:12], line[12:20], today):
            out[code.zfill(3)] = name
    return out


def previous_fares() -> dict:
    """The fares.json already in the repo, or nothing when there is none."""
    try:
        return json.loads(FARES_OUT.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def parse_fares(data: bytes, today: datetime.date, previous: dict) -> dict:
    """The three code tables of fares.json.

    A table that parses to fewer than its MIN_ENTRIES keeps the one in
    `previous`, the committed file, so a feed that has shifted under the
    positions costs a month's updates rather than the names themselves.
    """
    zf = zipfile.ZipFile(io.BytesIO(data))
    tables = {
        "ticketTypes": parse_tty(zf, today),
        "routes": parse_rte(zf, today),
        "discounts": parse_dis(zf, today),
    }
    kept = {}
    for key, entries in tables.items():
        if len(entries) < MIN_ENTRIES[key]:
            if key in previous:
                print(f"warning: only {len(entries)} {key} parsed, keeping the committed table")
                kept[key] = previous[key]
            else:
                print(f"warning: only {len(entries)} {key} parsed and none committed, leaving them out")
            continue
        kept[key] = {k: entries[k] for k in sorted(entries)}
    return kept


def parse_loc(data: bytes, today: datetime.date) -> dict:
    """Extract current NLC -> {name, crs} from the .LOC member of the feed."""
    zf = zipfile.ZipFile(io.BytesIO(data))
    loc_name = next(n for n in zf.namelist() if n.upper().endswith(".LOC"))

    out = {}
    with zf.open(loc_name) as f:
        for raw in f:
            line = raw.decode("latin-1")
            kind = line[0:2]
            if kind not in ("RL", "RG"):
                continue
            try:
                end = datetime.datetime.strptime(line[9:17], "%d%m%Y").date()
                start = datetime.datetime.strptime(line[17:25], "%d%m%Y").date()
            except ValueError:
                continue
            if start > today or end < today:
                continue

            if kind == "RL":
                nlc = line[36:40]
                name = line[40:56].strip()
                crs = line[56:59].strip()
            else:
                # group records carry no separate NLC field; derive it from
                # the UIC code (70 + NLC + check digit)
                nlc = line[4:8]
                name = line[33:49].strip()
                crs = ""

            if not nlc.strip() or not name:
                continue
            entry = {"n": title_case(name)}
            if crs:
                entry["c"] = crs
            out[nlc] = entry
    return out


def main():
    today = datetime.date.today()
    data = fetch_fares()
    entries = parse_loc(data, today)
    if len(entries) < 1000:
        raise SystemExit(f"only {len(entries)} NLC entries parsed, refusing to write")
    write(entries)
    size_kb = OUT.stat().st_size / 1024
    print(f"wrote {len(entries)} NLC entries to {OUT} ({size_kb:.0f} KiB)")

    fares = parse_fares(data, today, previous_fares())
    if fares:
        write_table(FARES_OUT, {"_note": FARES_NOTE, **fares}, compact=True)
        counts = ", ".join(f"{len(v)} {k}" for k, v in fares.items())
        print(f"wrote {counts} to {FARES_OUT}")


def write(entries: dict) -> None:
    """The table with its note, compact since it is large and never read by eye."""
    table = {"_note": NOTE, "names": {k: entries[k] for k in sorted(entries)}}
    write_table(OUT, table, compact=True)


if __name__ == "__main__":
    main()
