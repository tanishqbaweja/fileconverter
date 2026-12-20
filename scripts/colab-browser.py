"""One independent CPU-only Colab browser job, keyed by public Git commit.

colab run --timeout 1800 scripts/colab-browser.py <sha> <1..18>
Only public code and synthetic fixtures. No user files, Drive or credentials.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

NODE = "node-v24.7.0-linux-x64"
NODE_HASH = "2fb405154d017f04d21b3d2273cc1cdfa824cfeffbd4225976454d06d5e381a4"
REPO = "https://github.com/tanishqbaweja/fileconverter.git"
GROUPS = [("media-planner-ordering", 1), ("privacy-offline", 1), ("static-host-policy", 1),
          ("media-remux", 6), ("audio-source-metadata", 1), ("audio-destination-scopes", 1),
          ("streaming-conversions", 4), ("image-conversions", 2), ("media-options", 1)]
JOBS = [(name, i, n) for name, n in GROUPS for i in range(n)]


def suite_specs(suite):
    yield from suite.get("specs", [])
    for child in suite.get("suites", []):
        yield from suite_specs(child)


def main(revision, number, *failed_titles):
    if not re.fullmatch("[0-9a-f]{40}", revision) or not 1 <= number <= len(JOBS):
        raise ValueError("Expected a full commit ID and a valid CPU job number")
    if os.name != "posix" or not Path("/content").is_dir() or Path("/dev/nvidia0").exists():
        raise RuntimeError("Use a fresh Colab CPU runtime only")
    suite, part, count = JOBS[number - 1]
    if failed_titles and (suite != "image-conversions" or len(failed_titles) > 10):
        raise ValueError("Only targeted image recovery is supported")
    started = time.monotonic()
    report = dict(job=number, revision=revision, suite=suite, part=part + 1, parts=count,
                  os="linux", cpuOnly=True, memoryAcceptance=False, status="failed")
    root = Path(tempfile.mkdtemp(prefix="fc-", dir="/content"))
    owner = root.stat()
    work = root / "work"
    env = dict(PATH=f"{work}/{NODE}/bin:" + os.environ["PATH"], LC_ALL="C.UTF-8",
               TMPDIR=str(work), TMP=str(work), TEMP=str(work), XDG_CACHE_HOME=str(work / "cache"),
               PLAYWRIGHT_BROWSERS_PATH=str(work / "pw"), npm_config_cache=str(work / "npm"),
               WRANGLER_SEND_METRICS="false", NEXT_TELEMETRY_DISABLED="1", CI="true",
               WITHIN_TEST_VIDEO="off", WITHIN_TEST_SYNTHETIC_HEVC="1",
               WITHIN_LOCAL_SVG_QUALIFICATION="1" if suite == "image-conversions" else "0",
               DEBIAN_FRONTEND="noninteractive", GIT_TERMINAL_PROMPT="0")

    def run(*cmd, timeout=180, check=True):
        proc = subprocess.run(cmd, cwd=root, env=env, timeout=timeout, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if check and proc.returncode:
            raise RuntimeError(f"{cmd[0]} exited {proc.returncode}: " + (proc.stderr or proc.stdout)[-1250:])
        if not check and proc.returncode:
            report["stderr"] = proc.stderr[-900:]
        return proc.stdout.strip()

    try:
        work.mkdir()
        report["phase"] = "preflight"
        report["diskFree"] = shutil.disk_usage(work).free
        if report["diskFree"] < 18 * 1024 ** 3:
            raise RuntimeError("Insufficient disk")
        run("git", "init", "--quiet")
        run("git", "remote", "add", "origin", REPO)
        run("git", "sparse-checkout", "set", "--no-cone", "/*", "!/evidence/", "!/outputs/", "!/output/")
        run("git", "fetch", "--quiet", "--filter=blob:none", "--depth=1", "--no-tags", "origin", revision)
        run("git", "checkout", "--quiet", "--detach", revision)
        if run("git", "rev-parse", "HEAD") != revision or (root / "test.mkv").exists():
            raise RuntimeError("Unexpected checkout")
        report["phase"] = "node"
        archive = "work/" + NODE + ".tar.xz"
        run("curl", "-fsSL", "--max-filesize", "64000000", "-o", archive,
            "https://nodejs.org/dist/v24.7.0/" + NODE + ".tar.xz")
        if run("sha256sum", archive).split()[0] != NODE_HASH:
            raise RuntimeError("Node download digest mismatch")
        run("tar", "-xf", archive, "-C", "work")
        report["node"] = run("node", "--version")
        report["phase"] = "dependencies"
        run("npm", "ci", "--no-fund", "--no-audit", timeout=300)
        env["PATH"] = str(root / "node_modules" / ".bin") + os.pathsep + env["PATH"]
        report["wrangler"] = run("wrangler", "--version").splitlines()[-1]
        pw = ["node", "node_modules/@playwright/test/cli.js"]
        if suite == "media-options":
            # This spec explicitly requires the branded channel. A bundled
            # Chromium build alone does not satisfy that request.
            browser = "/opt/google/chrome/chrome"
            if not Path(browser).exists():
                run(*pw, "install", "chrome", timeout=300)
        else:
            run(*pw, "install", "chromium", timeout=300)
            browser = run("node", "-e", "console.log(require('playwright').chromium.executablePath())")
        if "not found" in run("ldd", browser):
            run(*pw, "install-deps", "chromium", timeout=300)
        if suite in ("streaming-conversions", "image-conversions") and not shutil.which("bsdtar", path=env["PATH"]):
            run("apt-get", "update", "-qq")
            run("apt-get", "install", "-y", "--no-install-recommends", "libarchive-tools")
        if suite in ("image-conversions", "streaming-conversions"):
            run(sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--target",
                str(work / "validators"), "-r", "scripts/requirements-ci-validators.txt")
            env["PYTHONPATH"] = str(work / "validators")
        report["phase"] = "inventory"
        test = [*pw, "test", f"tests/browser/{suite}.spec.ts", "--reporter=json"]
        if suite == "static-host-policy":
            test.append("tests/browser/svg-publication-gate.spec.ts")
        plan = json.loads(run(*test, "--list"))
        names = sorted(s["title"] for s in suite_specs(plan))
        if len(names) != len(set(names)) or len(names) < count:
            raise RuntimeError("Non-unique or empty test partition")
        chosen = names[part::count]
        if failed_titles:
            if not set(failed_titles) <= set(chosen):
                raise ValueError("Recovery must stay in the original CPU job")
            chosen = sorted(set(failed_titles))
            report["recovery"] = chosen
        report.update(total=len(names), selected=len(chosen),
                      inventorySha256=hashlib.sha256(json.dumps(names).encode()).hexdigest())
        if count > 1:
            # Playwright matches against the full title including the filename.
            # A suffix alone can also match e.g. "sevenzip-to-tar-gz ...".
            test.extend(["--grep", r"\.spec\.ts (?:" + "|".join(re.escape(t) for t in chosen) + ")$"])
            subset = json.loads(run(*test, "--list"))
            if sorted(s["title"] for s in suite_specs(subset)) != chosen:
                raise RuntimeError("Partition title mismatch before browser startup")
        report["phase"] = "browser"
        raw = run(*test, timeout=1150, check=False)
        data = json.loads(raw)
        results = list(suite_specs(data))
        report["stats"] = data["stats"]
        report["errors"] = [e.get("message", "")[:550] for e in data.get("errors", [])[:2]]
        report["failed"] = [s["title"] for s in results if not s["ok"]][:10]
        if report["failed"]:
            report["firstError"] = next((r["error"]["message"][:780] for s in results for t in s["tests"]
                                         for r in t["results"] if r.get("error", {}).get("message")), None)
            report["diagnostics"] = [{ "title": s["title"], "errors": [
                str(e.get("message", ""))[:480] for t in s["tests"] for r in t["results"]
                for e in r.get("errors", [])[:2]] } for s in results if not s["ok"]][:10]
        if (sorted(s["title"] for s in results) != chosen or report["errors"] or report["failed"]
                or any(data["stats"][key] for key in ["skipped", "unexpected", "flaky"])
                or data["stats"]["expected"] != len(chosen)):
            raise RuntimeError("Not all assigned tests passed exactly once")
        report["status"] = "passed"
    except Exception as error:
        report["error"] = str(error)[:1500]
    finally:
        current = root.stat()
        if (root.parent != Path("/content") or root.resolve() != root or
                (owner.st_dev, owner.st_ino) != (current.st_dev, current.st_ino)):
            raise RuntimeError("Owned checkout changed")
        shutil.rmtree(root)
        report.update(scratchRemoved=not root.exists(), seconds=round(time.monotonic() - started, 3))
        print("WITHIN_JOB " + json.dumps(report), flush=True)


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), *sys.argv[3:])
