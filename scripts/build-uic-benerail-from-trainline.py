#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 ave
# SPDX-License-Identifier: MIT OR EUPL-1.2

"""Build the UIC, Benerail and SNCF station name tables from trainline-eu/stations.

Provenance
----------
https://github.com/trainline-eu/stations is a single CSV of European stations
with the identifiers each distributor uses for them. It is published under the
Open Data Commons Open Database License (ODbL) 1.0, so the tables extracted
here are a derived database: they carry attribution, and anyone redistributing
them has to keep them under ODbL. The note travels inside each JSON file as
`_note` so it cannot be separated from the data, and is repeated in
src/lib/tickets/stations.ts and the README credits.

Three tables come out of it, because tickets identify stations three ways:

* `uic` -> the seven digit UIC location code, which is what FCB records mean by
  stationCodeTable = stationUIC, and what DB's 0080BL S035/S036 blocks encode.
  For Germany this is *not* the domestic IBNR: Koeln Hbf is UIC 8015458 but
  IBNR 8000207, and it is the UIC number that DB puts in the barcode. The IBNR
  lives in the CSV's `db_id` column and is deliberately not used here.
* `benerail_id` -> the five character mnemonic that SNCF e-billets and ELB
  barcodes carry (FRPST, FRAEG). Despite the FR prefix on most entries it
  covers the foreign stations sold to as well, and the German ones are a large
  part of ELB's traffic.

  Not `sncf_id`, the neighbouring column. The two mostly agree, which makes
  the mistake easy to miss: FRPST, FRPLY and DEKOH are the same string in
  both. But hundreds of mnemonics name a *different station* in the two
  spaces, most of them German, so a table built from the wrong column calls
  DEFLS Freilassing where the barcode means Salzburg, and DEAND Kulmbach where
  it means Andernach. `benerail_id` also covers more stations.

  Codes that appear only as an `sncf_id` are deliberately not merged in as a
  fallback. A code that is not a Benerail id is not made into one by there
  being nothing better: showing the mnemonic unresolved says this app does not
  know, which is true, where a name from the neighbouring space says something
  false in the same place a correct answer would go.
* `sncf_id` -> SNCF's own five character id, which TER tickets carry. Most of
  the stations only regional trains call at have no Benerail id at all, so it
  is a table of its own, and neither one fills in for the other.

Rows without the identifier in question are skipped, which drops the coach and
bus stops that make up most of the file.

Usage:
    python scripts/build-uic-benerail-from-trainline.py
"""
import csv
import io
import json
import pathlib
import sys

from tablegen import fetch, write_table

REPO = pathlib.Path(__file__).parent.parent
DATA = REPO / "src" / "lib" / "tickets" / "data"

URL = "https://raw.githubusercontent.com/trainline-eu/stations/master/stations.csv"

NOTE = (
    "Derived from https://github.com/trainline-eu/stations, which is published "
    "under the Open Data Commons Open Database License (ODbL) 1.0. This table "
    "is a derived database: keep the attribution and keep it under ODbL. "
    "Rebuilt by scripts/build-uic-benerail-from-trainline.py; do not edit by hand, put "
    "corrections in the OVERRIDES map in src/lib/tickets/stations.ts."
)

# Sanity floors, set comfortably below what the source has held for years, so
# a collapse means the CSV changed shape rather than half of Europe closing
# its stations.
MIN_UIC = 20000
MIN_BENERAIL = 9000
MIN_SNCF = 7000


def write(path: pathlib.Path, stations: dict[str, str], key) -> None:
    ordered = {k: stations[k] for k in sorted(stations, key=key)}
    payload = {"_note": NOTE, "stations": ordered}
    write_table(path, payload)
    print(f"{path.relative_to(REPO)}: {len(ordered)} entries")


def keep_register_apart(catalogue: dict[str, str]) -> None:
    """Drop from the PLC register any code the catalogue now has.

    The two tables must never hold the same code (loadUicStations merges them
    without arbitrating, and they come on different terms), and the register
    is only rebuilt by hand from an export this workflow does not have. So a
    code the catalogue gains is taken out of the register here. It is a
    subtraction, which is all the register may undergo without its export.
    """
    path = DATA / "plc-stations.json"
    if not path.exists():
        return
    table = json.loads(path.read_text(encoding="utf-8"))
    stations = table["stations"]
    covered = [code for code in stations if code in catalogue]
    if not covered:
        return
    for code in covered:
        del stations[code]
    write_table(path, table)
    print(f"{path.relative_to(REPO)}: dropped {len(covered)} codes the catalogue now covers")


def main() -> int:
    try:
        text = fetch(URL, timeout=300).decode("utf-8")
    except Exception as exc:  # noqa: BLE001 - the workflow reports and moves on
        print(f"could not fetch the station list: {exc}", file=sys.stderr)
        return 1

    uic: dict[str, str] = {}
    benerail: dict[str, str] = {}
    sncf: dict[str, str] = {}
    for row in csv.DictReader(io.StringIO(text), delimiter=";"):
        name = (row.get("name") or "").strip()
        if not name:
            continue
        code = (row.get("uic") or "").strip()
        # Seven digits, country prefix included. Anything else is a stray value
        # rather than a UIC location code.
        if len(code) == 7 and code.isdigit():
            uic[code] = name
        mnemonic = (row.get("benerail_id") or "").strip().upper()
        if len(mnemonic) == 5 and mnemonic.isalpha():
            benerail[mnemonic] = name
        sncf_id = (row.get("sncf_id") or "").strip().upper()
        if len(sncf_id) == 5 and sncf_id.isalpha():
            sncf[sncf_id] = name

    if len(uic) < MIN_UIC or len(benerail) < MIN_BENERAIL or len(sncf) < MIN_SNCF:
        print(
            f"only {len(uic)} UIC codes, {len(benerail)} mnemonics and {len(sncf)} SNCF ids, "
            "refusing to write",
            file=sys.stderr,
        )
        return 1

    write(DATA / "uic-stations.json", uic, int)
    write(DATA / "benerail-stations.json", benerail, str)
    write(DATA / "sncf-stations.json", sncf, str)
    keep_register_apart(uic)
    return 0


if __name__ == "__main__":
    sys.exit(main())
