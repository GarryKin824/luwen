"""Build the portable edition from the same self-contained HTML as the release."""
import argparse
import gzip
import os
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parents[1]

CAMPUS = ROOT/"campus"


def prepare():
    page = (ROOT.parent/"dist/index.html").read_text(encoding="utf-8")
    qr = (CAMPUS/"qrcode.js").read_text(encoding="utf-8")
    if "</script" in qr.lower():
        raise ValueError("Unexpected inline script delimiter")
    prefix, app = page.rsplit("<script>", 1)
    source = (prefix+"<script>\n'use strict';\n"+qr+"\n"+app).encode("utf-8")
    (CAMPUS/"page.gz").write_bytes(gzip.compress(source,compresslevel=9,mtime=0))


def build(target, platform="windows"):
    prepare()
    exe = target.resolve()/("Luwen.exe" if platform=="windows" else "luwen")
    target.mkdir(exist_ok=True,parents=True)
    env = dict(os.environ, GOOS=platform, GOARCH="amd64", CGO_ENABLED="0")
    subprocess.run(["go","build","-trimpath","-buildvcs=false","-ldflags=-s -w","-o",str(exe),"."],
                   check=True,cwd=CAMPUS,env=env)
    return [(exe.name,exe),("LICENSE", ROOT.parent/"LICENSE"),("README.md",CAMPUS/"README.md"),
            ("QR-LICENSE.txt", CAMPUS/"QR-LICENSE.txt")]
