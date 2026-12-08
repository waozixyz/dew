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
    for name in ["app.zx", "main.js", "runtime.js", "format.js"]:
        if not (target / name).is_file():
            sys.exit(f"missing {name} in {target}: build with ./ziran build --target web first")
    providers = [path.name for path in sorted(target.glob("service-*.js"))]
    if "service-dew-host.js" not in providers:
        sys.exit(
            "the linked image binds dew-host but its browser provider is missing; "
            "apps/waozi/dew must provide host/dew-host/service.json with a web "
            "provider through ZIRAN_SERVICE_PATH"
        )
    for path in site.iterdir():
        if path.is_file():
            shutil.copyfile(path, target / path.name)
    print(f"assembled {target} with the Dew PWA shell")


if __name__ == "__main__":
    main()
