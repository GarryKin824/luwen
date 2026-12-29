"""Build optional, same-origin OCR assets. Requires only Python 3.12 stdlib.

    py -3.12 -B -X utf8 src/web/build_course_image.py --site dist/site

For a network-free rebuild, supply --sources DIR containing the two upstream
files named below. No npm installation or package scripts run. Publish both
outputs next to series.bin. Serve the .bin as binary, without Content-Encoding.
"""
import argparse
import gzip
import hashlib
import io
import tarfile
import urllib.request
from pathlib import Path


CORE = ("https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-6.1.2.tgz",
        "1b5863e7d912de9fc639222a38ede7876b2344565f8ad8d9527b242b0d793e24")
LANG = ("https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/chi_sim.traineddata",
        "a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730")
PACK = "72fa3f7f41baa8df24514e79d56c46c7fa47287bfa55ac3e3922fbb233f31e7b"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(source, sources):
    url, expected = source
    name = url.rsplit("/", 1)[1]
    if sources:
        raw = (sources / name).read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=60) as response:
            raw = response.read(16 * 1024 * 1024)
    if digest(raw) != expected:
        raise ValueError(f"{name} failed SHA-256 verification")
    return raw


def build(site, sources=None):
    with tarfile.open(mode="r:gz", fileobj=io.BytesIO(read(CORE, sources))) as archive:
        def member(ext):
            return archive.extractfile("package/tesseract-core-simd-lstm." + ext).read()
        script, wasm = member("js"), member("wasm")
    lang = read(LANG, sources)
    notices = Path(__file__).with_name("vendor") / "course-image" / "LICENSES.txt"
    licenses = notices.read_text(encoding="utf-8").encode("utf-8")
    data = script + wasm + lang + licenses
    if digest(data) != PACK:
        raise ValueError("Unexpected OCR bundle. Verify files and client digest before distributing.")
    site.mkdir(parents=True, exist_ok=True)
    print("Unpacked bytes and SHA-256", len(data), PACK)
    for name, body in [(f"course-ocr-{PACK[:8]}.bin", gzip.compress(data, compresslevel=9, mtime=0)),
                       ("course-ocr-LICENSES.txt", licenses)]:
        (site / name).write_bytes(body)
        print(name, len(body), digest(body))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", required=True, type=Path)
    parser.add_argument("--sources", type=Path)
    args = parser.parse_args()
    build(args.site, args.sources)
