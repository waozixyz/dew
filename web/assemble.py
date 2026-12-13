#!/usr/bin/env python3
"""Assemble the Dew PWA around the current ./ziran --target web output."""
import argparse
import hashlib
import re
import shutil
import sys
from pathlib import Path


RUNTIME = ("index.js", "index-web.zx", "index-native-module.mjs", "index.wasm")


def publish_runtime(target, site):
    # index.js pins the ZX image by digest. Keep every relative import in the
    # same build, even when the CDN caches JavaScript longer than the image.
    files = [target / name for name in RUNTIME]
    files.append(site / "referral.js")
    digest = hashlib.sha256()
    for path in files:
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    bundle = target / ("app-" + digest.hexdigest()[:24])
    shell = (site / "index.html").read_text(encoding="utf-8")
    for name in ("index.js", "referral.js"):
        reference = f'"/{name}"'
        if shell.count(reference) != 1:
            sys.exit(f"expected one {reference} in the Dew shell")
        shell = shell.replace(reference, f'"/{bundle.name}/{name}"')

    bundle.mkdir(exist_ok=True)
    for name in RUNTIME:
        (target / name).replace(bundle / name)
    shutil.copyfile(site / "referral.js", bundle / "referral.js")
    (target / "index.html").write_text(shell, encoding="utf-8")

    # A repeated build must only package the current runtime.
    for previous in target.glob("app-*"):
        if previous != bundle and re.fullmatch(r"app-[0-9a-f]{24}", previous.name):
            for name in (*RUNTIME, "referral.js"):
                (previous / name).unlink(missing_ok=True)
            previous.rmdir()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", help="the ./ziran build --target web output directory")
    args = parser.parse_args()
    target = Path(args.build).resolve()
    dew = Path(__file__).resolve().parents[1]
    site = dew / "site"
    # The web compiler bundles the runtime and service providers into index.js.
    for name in RUNTIME:
        if not (target / name).is_file():
            sys.exit(f"missing {name} in {target}: build with ./ziran build --target web first")
    if b'"dew-host"' not in (target / "index.js").read_bytes():
        sys.exit("the web bundle is missing the dew-host service")
    for path in site.iterdir():
        if path.is_file() and path.name not in ("index.html", "referral.js"):
            shutil.copyfile(path, target / path.name)
    publish_runtime(target, site)
    print(f"assembled {target} with the Dew PWA shell")


if __name__ == "__main__":
    main()
