from __future__ import annotations

import sys
from collections.abc import Sequence
from pathlib import Path

from invisible_crew.scaffold import ScaffoldError, create_crew
from invisible_crew.seed import main as seed_main


def main(
    argv: Sequence[str] | None = None,
    *,
    repository_root: Path | None = None,
) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0] == "seed":
        return seed_main(args)
    if len(args) != 2 or args[0] != "new":
        print("usage: python -m invisible_crew {new,seed} <name>", file=sys.stderr)
        return 2

    try:
        destination = create_crew(args[1], repository_root=repository_root)
    except ScaffoldError as error:
        print(str(error), file=sys.stderr)
        return 1

    print(f"created: {destination.parent.name}/{destination.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
