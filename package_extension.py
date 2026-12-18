"""Build separate Chromium and Firefox ZIPs without modifying the loaded extension."""
import hashlib
import json
import re
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
EXT = ROOT / "extension"
DIST = ROOT / "dist"
FILES = (
    "16.png", "32.png", "48.png", "128.png", "logo.svg", "manifest.json",
    "background.js", "controls.js", "content.js", "player.js", "mux.js",
    "mux.html", "offscreen.js", "popup.css", "popup.html", "popup.js",
    "mediabunny.js", "mediabunny-LICENSE.txt",
)


def write_entry(out, name, data):
    # Fixed timestamps and file attributes keep the archive independent of the checkout.
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    out.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)


def check_version(tag):
    version = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))["version"]
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    if not re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", version) or not (
        version == package["version"] == lock["version"] == lock["packages"][""]["version"]
    ):
        raise SystemExit("Inconsistent project versions")
    if tag and tag != "v" + version:
        raise SystemExit(f"Expected tag v{version}, got {tag}")


def build(firefox=False):
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["background"] == {"service_worker": "background.js"}
    suffix = "-Firefox" if firefox else ""
    if firefox:
        manifest.pop("key")
        manifest["permissions"].remove("offscreen")
        manifest["background"] = {"scripts": ["mediabunny.js", "mux.js", "background.js"]}
        manifest["browser_specific_settings"] = {
            "gecko": {
                "id": "aniload@extension.local",
                "strict_min_version": "140.0",
                "data_collection_permissions": {
                    "required": ["browsingActivity", "websiteContent"]
                },
            }
        }
    archive = DIST / f"AniLoad-{manifest['version']}{suffix}.zip"
    with ZipFile(archive, "w") as out:
        for filename in FILES:
            path = EXT / filename
            if path.is_symlink() or not path.is_file():
                raise ValueError(f"Invalid extension file: {filename}")
            data = path.read_bytes()
            if firefox and filename == "manifest.json":
                data = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
            write_entry(out, filename, data)
    with ZipFile(archive) as check:
        assert check.testzip() is None
        if check.namelist() != list(FILES) or any("/" in name or "\\" in name for name in check.namelist()):
            raise ValueError(f"Expected only extension files at the root of {archive.name}")
        assert json.loads(check.read("manifest.json")) == manifest
        scripts = manifest["background"]["scripts"] if firefox else [manifest["background"]["service_worker"]]
        for file in [*scripts, *manifest["icons"].values(), manifest["action"]["default_popup"],
                     *manifest["content_scripts"][0]["js"]]:
            assert file in check.namelist()
    print(archive.name, manifest["background"])
    return archive


if __name__ == "__main__":
    check_version(sys.argv[1] if len(sys.argv) > 1 else None)
    DIST.mkdir(exist_ok=True)
    archives = [build(), build(firefox=True)]
    checksums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in archives)
    (DIST / "SHA256SUMS").write_bytes(checksums.encode("ascii"))
