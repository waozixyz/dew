#!/usr/bin/env python3
"""Assemble the Dew PWA around the current ./ziran --target web output."""
import argparse
import shutil
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", help="the ./ziran build --target web output directory")
    args = parser.parse_args()
    target = Path(args.build).resolve()
    dew = Path(__file__).resolve().parents[1]
    site = dew / "site"
    for name in ["index-web.zx", "index.js", "index-runtime.js", "index-format.js"]:
        if not (target / name).is_file():
            sys.exit(f"missing {name} in {target}: build with ./ziran build --target web first")
    if not (target / "index-service-dew-host.js").is_file():
        sys.exit(
            "the linked image binds dew-host but its browser provider is missing; "
            "apps/waozi/dew must provide host/dew-host/service.json with a web "
            "provider declared in ziran.toml"
        )
    for path in site.iterdir():
        if path.is_file():
            shutil.copyfile(path, target / path.name)
    print(f"assembled {target} with the Dew PWA shell")


if __name__ == "__main__":
    main()
