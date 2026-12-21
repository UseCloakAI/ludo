#!/usr/bin/env python3
"""Copy the shared engine runtime into a game's lge/ folder, or compare it."""
import argparse
from pathlib import Path
from shutil import copyfile

source = Path(__file__).resolve().parents[1] / "lge"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("game", type=Path, help="existing game root, such as ../my-game")
parser.add_argument("--check", action="store_true", help="report missing or changed runtime files without writing")
parser.add_argument("--demo", action="store_true", help="include the racing example")
args = parser.parse_args()
if not args.game.is_dir():
    parser.error("game root must be an existing directory")
target = args.game.resolve() / "lge"
if target.resolve() == source or target.is_symlink():
    parser.error("choose a separate game directory without a linked lge folder")

files = [source / "LICENSE", *source.glob("*.js"), *source.glob("live/*.js"), *source.glob("pulse/*.js"), *source.glob("pulse/*.json")]
if args.demo:
    files.extend(f for f in (source / "examples").rglob("*") if f.is_file())
changed = 0
for src in sorted(files):
    rel = src.relative_to(source)
    dst = target / rel
    if dst.resolve() != dst:
        parser.error(f"refusing to follow a link at {dst}")
    if dst.is_file() and dst.read_bytes() == src.read_bytes():
        continue
    changed += 1
    print("differs" if args.check else "copying", rel)
    if not args.check:
        dst.parent.mkdir(parents=True, exist_ok=True)
        copyfile(src, dst)
print(f"{len(files)} files checked, {changed} differences")
raise SystemExit(int(args.check and changed > 0))
