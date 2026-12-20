"""Colab CPU preflight. Only a public synthetic seed enters this VM.

Run with: colab run --timeout 600 scripts/colab-mkv-fixture.py
No local input paths, account tokens, user video or media upload. This is
fixture generation, not a browser conversion or a Windows memory result.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


REVISION = "0392fb4678409c02b4c9156d0c6a3788891315a6"
BASE = f"https://raw.githubusercontent.com/tanishqbaweja/fileconverter/{REVISION}"
FFMPEG_REVISION = "7e3781e3ca8a9f5cc6ba14e05cc5fd12498bbaa9"
SEED = "within-test-synthetic-hevc-aac.mkv"
EXPECTED = {
    1: (5945271, "5b8fdc40c1679299442736984826ff4d01be2e69915906ea4e31c0dde267dedc"),
    2: (11887449, "fe5f8d41d50faf86054455b7a97d47b754aaf39fbe6883f4c0496767224a2629"),
    900: (5347972392, "5583bb8ed097334b08952765ef915c3e8062dd1290c561d4d62e58571389b9a7"),
}


def main():
    if os.name != "posix" or not Path("/content").is_dir():
        raise RuntimeError("Run only on a fresh Colab CPU runtime")
    checkout = Path(tempfile.mkdtemp(dir="/content", prefix="within-fixture-"))
    owner = checkout.stat()
    work = checkout / "work"
    work.mkdir()
    env = {"PATH": os.environ["PATH"], "TMPDIR": str(work), "LC_ALL": "C"}

    def run(*args, directory=work, build=False):
        proc = subprocess.run(args, check=True, cwd=directory, env=env, timeout=480,
                              stdout=subprocess.DEVNULL if build else subprocess.PIPE, text=True)
        return None if build else proc.stdout.strip()

    result = {"sourceRevision": REVISION, "browserAcceptance": False, "files": []}
    try:
        result["freeBytes"] = shutil.disk_usage(work).free
        if result["freeBytes"] < 18 * 1024 ** 3:
            raise RuntimeError("Less than 18 GiB of scratch available")
        # Ubuntu 6.1.1 gave the same length but different bytes. Build only the
        # native fixture generator, at the revision used for the Windows oracle.
        src = work / "ffmpeg-src"
        run("git", "init", "--quiet", str(src))
        run("git", "fetch", "--quiet", "--depth=1", "--no-tags",
            "https://github.com/FFmpeg/FFmpeg.git", FFMPEG_REVISION, directory=src)
        if run("git", "rev-parse", "FETCH_HEAD", directory=src) != FFMPEG_REVISION:
            raise RuntimeError("Unexpected generator revision")
        run("git", "checkout", "--quiet", "--detach", FFMPEG_REVISION, directory=src)
        run("./configure", "--disable-doc", "--disable-debug", "--disable-asm", "--disable-network",
            "--disable-autodetect", "--disable-optimizations", "--disable-programs", "--disable-everything",
            "--enable-ffmpeg", "--enable-protocol=file", "--enable-demuxer=matroska", "--enable-muxer=matroska",
            "--enable-parser=hevc,aac", "--enable-decoder=hevc,aac", "--extra-cflags=-w", directory=src, build=True)
        run("make", "-s", "-j2", "ffmpeg", directory=src, build=True)
        generator = str(src / "ffmpeg")
        result["generatorRevision"] = FFMPEG_REVISION
        result["generator"] = run(generator, "-version").splitlines()[0]
        result["browserInstalled"] = any(shutil.which(name) for name in ("google-chrome", "chromium", "chromium-browser"))
        for loops, (size, digest) in EXPECTED.items():
            started = time.monotonic()
            name = SEED if loops == 1 else f"loop-{loops}.mkv"
            if loops == 1:
                run("curl", "--fail", "--silent", "--show-error", "--max-filesize", str(size),
                    "--output", name, BASE + "/fixtures/media/" + SEED)
            else:
                run(generator, "-v", "error", "-n", "-copyts", "-stream_loop", str(loops - 1),
                    "-i", SEED, "-map", "0", "-c", "copy", "-avoid_negative_ts", "disabled",
                    "-fflags", "+bitexact", name)
            actual = (work / name).stat().st_size, run("sha256sum", name).split()[0]
            result["files"].append({"loops": loops, "bytes": actual[0], "sha256": actual[1],
                                    "matches": actual == (size, digest), "seconds": round(time.monotonic() - started, 3)})
            if actual != (size, digest):
                result["status"] = "incompatible-generator-stop-before-using-media"
                break
            if loops != 1:
                (work / name).unlink()
        else:
            result["status"] = "exact-5gb-source-reproduced"
    finally:
        if checkout.parent != Path("/content") or checkout.resolve() != checkout:
            raise RuntimeError("Unexpected scratch path")
        current = checkout.stat()
        if (owner.st_dev, owner.st_ino) != (current.st_dev, current.st_ino):
            raise RuntimeError("Scratch ownership changed")
        shutil.rmtree(checkout)
        result["scratchRemoved"] = not checkout.exists()
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
