"""Post-build checks for sahaj-idea-deck.pptx.

Verifies that non-ASCII copy survived the OOXML round-trip and that every
Devanagari run is explicitly assigned a Devanagari-capable font, so PowerPoint
does not silently fall back on a machine without Nirmala UI.

Run from the repo root:  python deck/scripts/check_encoding.py
"""

import re
import sys
import zipfile
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "sahaj-idea-deck.pptx"

# Characters that have caused trouble in earlier builds, keyed by ASCII name.
CHECKS = {
    "devanagari_sa": "\u0938",
    "devanagari_ha": "\u0939",
    "devanagari_ii": "\u0940",
    "ge": "\u2265",
    "le": "\u2264",
    "approx": "\u2248",
    "rarrow": "\u2192",
    "lrarrow": "\u2194",
    "tau": "\u03c4",
    "kappa": "\u03ba",
    "ellipsis": "\u2026",
    "emdash": "\u2014",
    "middot": "\u00b7",
    "times": "\u00d7",
}

DEVANAGARI = re.compile(r"[\u0900-\u097F]")
RUN = re.compile(r"<a:r>(.*?)</a:r>", re.S)


def main() -> int:
    if not PATH.exists():
        print(f"FAIL missing {PATH}")
        return 1

    z = zipfile.ZipFile(PATH)
    failures = []

    for i in range(1, 11):
        xml = z.read(f"ppt/slides/slide{i}.xml").decode("utf-8")
        if "\ufffd" in xml:
            failures.append(f"slide{i}: replacement character U+FFFD present")
        found = [name for name, ch in CHECKS.items() if ch in xml]
        print(f"slide {i:>2}: " + (" ".join(found) if found else "-"))

    print("\nDevanagari runs:")
    for i in range(1, 11):
        xml = z.read(f"ppt/slides/slide{i}.xml").decode("utf-8")
        for m in RUN.finditer(xml):
            run = m.group(1)
            text = re.sub(r"<[^>]+>", "", run)
            if not DEVANAGARI.search(text):
                continue
            latin = re.search(r'<a:latin typeface="([^"]*)"', run)
            ea = re.search(r'<a:ea typeface="([^"]*)"', run)
            latin_face = latin.group(1) if latin else None
            ea_face = ea.group(1) if ea else None
            ok = latin_face == "Nirmala UI" and ea_face == "Nirmala UI"
            print(
                f"slide {i:>2}: latin={latin_face!r} ea={ea_face!r} "
                f"chars={len(text)} ok={ok}"
            )
            if not ok:
                failures.append(
                    f"slide{i}: Devanagari run without Nirmala UI "
                    f"(latin={latin_face!r}, ea={ea_face!r})"
                )

    if failures:
        print("\nFAIL")
        for failure in failures:
            print(" -", failure)
        return 1

    print("\nOK: encoding and Devanagari fonts verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
