#!/usr/bin/env python3
"""Emit the browser installed-application record of the shared Dew app.

The browser store installs one application from an install.json pointer
plus the artifact bytes; a revision that carries an optional
service_sha256 also carries a self-contained ESM provider module at
revisions/<sequence>/service.js, digest-verified before any load. This
builder writes that pointer and one base64 install record ready for
window.zxApps.install(metadata, base64Artifact, base64Service)."""
import argparse
import base64
import hashlib
import json
import re
import sys
import tomllib
from pathlib import Path


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", help="the apps/waozi/dew build directory")
    args = parser.parse_args()
    manifest = Path(__file__).resolve().parent.parent / "ziran.toml"
    app = tomllib.loads(manifest.read_text())["app"]
    sequence = app["sequence"]
    if type(sequence) is not int or sequence < 1:
        sys.exit("sequence must be a positive integer")
    build = Path(args.build)
    artifact = build / "dew.zx"
    service = build / "dew-service.js"
    for path in (artifact, service):
        if not path.is_file():
            sys.exit(
                f"missing {path}: run 'make -f apps/waozi/dew/Makefile build' "
                "and 'make -f apps/waozi/dew/Makefile web-service' first"
            )
    imports = re.search(r"^\s*import[\s(]", service.read_text(), re.MULTILINE)
    if imports:
        sys.exit(
            "dew-service.js must be fully self-contained; found an import "
            "statement: rebuild with the esbuild --bundle target"
        )
    record = {
        "id": app["id"],
        "api": app["api"],
        "sequence": sequence,
        "artifact": "artifact.zx",
        "sha256": digest(artifact),
        "service_sha256": digest(service),
    }
    install = {
        "metadata": record,
        "artifact": base64.b64encode(artifact.read_bytes()).decode("ascii"),
        "service": base64.b64encode(service.read_bytes()).decode("ascii"),
    }
    (build / "install.json").write_text(json.dumps(record) + "\n")
    (build / "install-record.json").write_text(json.dumps(install))
    print(
        f"wrote {build / 'install.json'} and {build / 'install-record.json'} "
        f"for {app['id']} api {app['api']} sequence {sequence}"
    )


if __name__ == "__main__":
    main()
