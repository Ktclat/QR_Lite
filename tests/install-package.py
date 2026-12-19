"""Verify the published installation ZIP in a clean Chromium profile."""
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

artifact = Path(sys.argv[1])
archives = list(artifact.glob("QR_Lite-*.zip"))
assert len(archives) == 1, archives
archive = archives[0]
digest = os.environ.get("QR_INSTALL_SHA256")
if digest is None:
    digest, name = archive.with_suffix(".zip.sha256").read_text(encoding="utf-8").split()
    assert name == archive.name
assert sha256(archive.read_bytes()).hexdigest() == digest, "Downloaded ZIP differs from build output"
with TemporaryDirectory(prefix="qr-lite-") as tmp, sync_playwright() as p:
    temp = Path(tmp)
    extension = (temp / "Extracted ZIP").resolve()
    with ZipFile(archive) as zipped:
        assert zipped.testzip() is None
        assert zipped.namelist().count("manifest.json") == 1, "Expected manifest.json at ZIP root"
        zipped.extractall(extension)
    manifest = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["manifest_version"] == 3
    with p.chromium.launch_persistent_context(
        user_data_dir=temp / "Clean profile",
        channel="chromium",
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
    ) as browser:
        worker = next((w for w in browser.service_workers if w.url.endswith("/worker.js")), None)
        if worker is None:
            worker = browser.wait_for_event(
                "serviceworker", predicate=lambda w: w.url.endswith("/worker.js"), timeout=15000
            )
        assert worker.evaluate("chrome.runtime.getManifest().version") == manifest["version"]
        assert worker.evaluate("typeof chrome.contextMenus.create") == "function"
        settings = browser.new_page()
        settings.goto(worker.url.rsplit("/", 1)[0] + "/result.html")
        expect(settings.get_by_role("heading", name="结果已过期")).to_be_visible()
        print(f"PASS: {archive.name} loads in bundled Chromium on {sys.platform}; result page is usable.")
