"""Load 0.3.3, replace its files in place, and exercise Chromium's Reload UI."""
import json
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

artifact, baseline = map(Path, sys.argv[1:])
archive, = artifact.glob("QR_Lite-*.zip")
with TemporaryDirectory(prefix="qr-lite-upgrade-") as tmp, sync_playwright() as p:
    root = Path(tmp).resolve()
    installation = root / "QR Lite"
    shutil.copytree(baseline, installation, ignore=shutil.ignore_patterns(".git", ".github"))
    old = json.loads((installation / "manifest.json").read_text(encoding="utf-8"))
    with ZipFile(archive) as zipped:
        new = json.loads(zipped.read("manifest.json"))
        assert old["version"] == "0.3.3" and new["version"] != old["version"]
        assert old.get("key") == new.get("key"), "Manifest key changes can alter the installed ID"
        launch = dict(
            user_data_dir=root / "Profile",
            channel="chromium",
            args=[f"--disable-extensions-except={installation}", f"--load-extension={installation}"],
        )
        if chrome := os.environ.get("QR_UPGRADE_CHROMIUM"):
            launch["executable_path"] = chrome

        def check_card(context, version, expected_id=None):
            page = context.new_page()
            page.goto("chrome://extensions")
            manager = page.locator("extensions-manager")
            toggle = manager.locator("#devMode")
            if all(toggle.get_attribute(attr) != "true" for attr in ("aria-pressed", "aria-checked")):
                toggle.click()
            items = manager.locator("extensions-item").filter(has_text=new["name"])
            expect(items).to_have_count(1)
            expect(items.locator("#version")).to_have_text(version)
            actual_id = items.evaluate("e => e.data?.id || e.id")
            assert actual_id and (expected_id is None or actual_id == expected_id)
            return page, items, actual_id

        with p.chromium.launch_persistent_context(**launch) as context:
            page, card, extension_id = check_card(context, old["version"])
            zipped.extractall(installation)
            card.locator("#dev-reload-button").click()
            expect(card.locator("#version")).to_have_text(new["version"])
            expect(card).to_have_count(1)
            check_card(context, new["version"], extension_id)
            result = context.new_page()
            result.goto(f"chrome-extension://{extension_id}/result.html")
            expect(result.get_by_role("heading", name="结果已过期")).to_be_visible()
        with p.chromium.launch_persistent_context(**launch) as context:
            check_card(context, new["version"], extension_id)
        print(f"PASS: {old['version']} → {new['version']}; one card, same ID after reload and restart.")
