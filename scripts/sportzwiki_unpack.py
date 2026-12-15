"""Rebuild the pages a `capture` probe run saved into its job log (scripts/sportzwiki_probe.py capture).

    python3 scripts/sportzwiki_unpack.py <job log file> <out dir>
"""
import base64
import gzip
import re
import sys
from pathlib import Path


def unpack(log: str, out: Path) -> list[str]:
    lines = [re.sub(r"^\S+Z ", "", x) for x in log.splitlines()]   # drop the Actions timestamp
    got, path, buf = [], None, []
    for x in lines:
        if x.startswith("=== CAPTURE "):
            path, buf = x.split()[2], []
        elif x.startswith("=== END ") and path:
            dest = (out / path).resolve()
            if out.resolve() not in dest.parents:                    # a path can't leave the output folder
                raise ValueError(f"bad path {path}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(gzip.decompress(base64.b64decode("".join(buf))))
            got.append(path)
            path = None
        elif path:
            buf.append(x.strip())
    return got


if __name__ == "__main__":
    for p in unpack(Path(sys.argv[1]).read_text(errors="replace"), Path(sys.argv[2])):
        print(p)
