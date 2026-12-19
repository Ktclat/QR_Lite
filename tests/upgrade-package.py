"""Load 0.3.5, run the optional updater, and exercise Chromium's Reload UI."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sys
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

artifact, baseline, updater = map(Path, sys.argv[1:])
updater = updater.resolve()
archive, = artifact.glob("QR_Lite-*.zip")
with TemporaryDirectory(prefix="qr-lite-upgrade-") as tmp, sync_playwright() as p:
    root = Path(tmp).resolve()
    installation = root / "扫码 QR Lite 安装目录"
    shutil.copytree(baseline, installation, ignore=shutil.ignore_patterns(".git", ".github"))
    old = json.loads((installation / "manifest.json").read_text(encoding="utf-8"))
    with ZipFile(archive) as zipped:
        new = json.loads(zipped.read("manifest.json"))
        assert old["version"] == "0.3.5" and new["version"] != old["version"]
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
            archive_path = archive.resolve()
            digest = os.environ["QR_INSTALL_SHA256"]

            def upgrade(path, zip_path, check, ok, message):
                result = subprocess.run(
                    ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive",
                     "-File", str(updater), "-InstallDir", str(path),
                     "-ZipPath", str(zip_path), "-Sha256", check],
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30,
                )
                output = result.stdout.decode("ascii", errors="replace")
                print(output, flush=True)
                assert (result.returncode == 0) == ok, output
                assert message in output, output

            def files(path):
                return {file.relative_to(path): sha256(file.read_bytes()).hexdigest()
                        for file in path.rglob("*") if file.is_file()}

            original_files = files(installation)
            unrelated = root / "unrelated"
            unrelated.mkdir()
            (unrelated / "marker.txt").write_text("keep")
            upgrade(unrelated, archive_path, digest, False, "manifest.json")
            assert list(unrelated.iterdir()) == [unrelated / "marker.txt"]
            managed = root / "BrowserProfile" / "Extensions" / ("a" * 32) / "0.3.5_0"
            managed.mkdir(parents=True)
            shutil.copyfile(installation / "manifest.json", managed / "manifest.json")
            managed_files = files(managed)
            upgrade(managed, archive_path, digest, False, "browser-managed")
            assert files(managed) == managed_files
            upgraded_manifest = json.loads((installation / "manifest.json").read_text(encoding="utf-8"))
            upgraded_manifest["update_url"] = "https://example.invalid/update"
            managed_copy = root / "copied-store-style-installation"
            managed_copy.mkdir()
            (managed_copy / "manifest.json").write_text(json.dumps(upgraded_manifest), encoding="utf-8")
            store_files = files(managed_copy)
            upgrade(managed_copy, archive_path, digest, False, "store identity")
            assert files(managed_copy) == store_files
            junction = root / "junction"
            subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(junction), str(installation)],
                           check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            try:
                upgrade(junction, archive_path, digest, False, "not a drive root or link")
            finally:
                junction.rmdir()
            upgrade(installation, archive_path, "0" * 64, False, "Actions checksum")
            for entry in [archive.name, "../outside.txt"]:
                bad = root / "invalid.zip"
                with ZipFile(bad, "w") as invalid:
                    invalid.writestr(entry, b"fixture, not an actual update")
                upgrade(installation, bad, sha256(bad.read_bytes()).hexdigest(),
                        False, "Unexpected ZIP entry")
            assert files(installation) == original_files
            assert not (root / "outside.txt").exists()
            assert not list(root.glob("*.backup-*"))
            upgrade(installation, archive_path, digest, True, "Backup:")
            backup, = root.glob("*.backup-*")
            assert files(backup) == original_files
            assert {path.as_posix(): checksum for path, checksum in files(installation).items()} == {
                entry.filename: sha256(zipped.read(entry)).hexdigest()
                for entry in zipped.infolist() if not entry.is_dir()
            }
            upgrade(installation, archive_path, digest, False, "already installed or newer")
            downgrade = root / ("QR_Lite-" + old["version"] + ".zip")
            with ZipFile(downgrade, "w") as previous:
                for entry in zipped.infolist():
                    if not entry.is_dir():
                        previous.write(backup / entry.filename, entry.filename)
            upgrade(installation, downgrade, sha256(downgrade.read_bytes()).hexdigest(),
                    False, "already installed or newer")
            assert list(root.glob("*.backup-*")) == [backup]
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
