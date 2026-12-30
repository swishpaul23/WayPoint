"""python -m transcript transcript.pdf --out folder

Prints counts and codes only: no names, courses, grades or file names.
"""
import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path

from .errors import TranscriptError
from .parse import parse
from .redact import redact


def main() -> int:
    args = argparse.ArgumentParser(prog="transcript")
    args.add_argument("pdf", type=Path)
    args.add_argument("--out", type=Path, required=True)
    options = args.parse_args()
    try:
        redacted = redact(options.pdf.read_bytes())
        record = parse(redacted)
    except TranscriptError as error:
        print(f"Could not read this transcript: {error.code}", file=sys.stderr)
        return 1
    options.out.mkdir(parents=True, exist_ok=True)
    write_private(options.out / "redacted.pdf", redacted.pdf)
    write_private(options.out / "transcript.json", json.dumps(record, indent=2).encode())
    states = Counter(a["state"] for a in record["attempts"])
    print("Removed:", ", ".join(f"{kind} x{count}" for kind, count in redacted.removed.items()))
    print(f"Read: {states['completed']} completed, {states['enrolled']} enrolled")
    print("To review:", ", ".join(i["code"] for i in record["issues"]) or "nothing")
    return 0


def write_private(path: Path, data: bytes) -> None:
    """Readable by the owner only."""
    path.unlink(missing_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
        file.write(data)


if __name__ == "__main__":
    sys.exit(main())
