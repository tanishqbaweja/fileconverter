// One production build in owned loopback scratch. The only source delta is
// admission of one deterministic synthetic input size in the UI and worker.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, realpath, rename, statfs, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { stageAvcMp4 } from "./stage-mkv-avc-mp4.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";

const run = promisify(execFile);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const policy = "lib/mkv-iso-clock-qualification.ts";
export const trialName = "within-test-scaled-avc.mkv";
export const nearTenName = "within-test-near-ten-avc.mkv";
export const nearTenSeconds = 2048;

// One extra duration of the same pinned GOP, not another bit-rate, encoder
// or probe. The browser adapter must have enough quota for the MP4 plus
// headroom; it cannot rely on free space on the host alone.
export function nearTenPreflight({usage,quota},inputBytes) {
  assert.ok(Number.isSafeInteger(inputBytes) && inputBytes>=10_000_000_000 && inputBytes<10_150_000_000);
  assert.ok(Number.isSafeInteger(usage) && usage===0 && Number.isSafeInteger(quota));
  const minimum = 10_300_000_000 + 256*1048576;
  assert.ok(quota-usage >= minimum,"Insufficient browser storage for the 10 GB trial");
  return {usage,quota,minimum};
}

// Read only the box headers and the bounded MP4 index. A wrapping 32-bit
// implementation may produce a plausible first hour and a corrupt tail.
export async function inspectScaleIndex(reader, size, nearTen = false, chaptered = false) {
  assert.equal(typeof nearTen,"boolean");
  assert.ok(typeof chaptered==="boolean" && !(nearTen && chaptered));
  assert.ok(Number.isSafeInteger(size) && (nearTen ? size >= 9_900_000_000 && size <= 10_300_000_000 :
    size > 2 ** 32 && size <= 6 * 1024 ** 3));
  const moofs = new Set(), header = Buffer.alloc(8), digest = createHash("sha256");
  let at = 0, count = 0, trailer, previous;
  while (at < size) {
    assert.ok(++count <= 12288);
    assert.equal((await reader.read(header, 0, 8, at)).bytesRead, 8);
    digest.update(header);
    const length = header.readUInt32BE(), type = header.toString("latin1", 4);
    assert.ok(length >= 8 && length <= size - at);
    if (count <= 2) assert.equal(type, count === 1 ? "ftyp" : "moov");
    else if (type === "mfra") {
      assert.equal(previous, "mdat");
      assert.ok(at + length === size && length <= 256 * 1024);
      trailer = Buffer.alloc(length);
      assert.equal((await reader.read(trailer, 0, length, at)).bytesRead, length);
      digest.update(trailer);
    } else {
      assert.equal(type, previous === "moof" ? "mdat" : "moof");
      if (type === "moof") moofs.add(at);
    }
    previous = type;
    at += length;
  }
  assert.ok(trailer && trailer.length >= 72);
  const end = trailer.length - 16;
  assert.equal(trailer.readUInt32BE(end), 16);
  assert.equal(trailer.toString("latin1", end + 4, end + 8), "mfro");
  assert.equal(trailer.readUInt32BE(end + 12), trailer.length);
  const tracks = [];
  for (let pos = 8; pos < end;) {
    assert.ok(pos + 24 <= end && tracks.length < (chaptered ? 3 : 2));
    const n = trailer.readUInt32BE(pos + 20), length = trailer.readUInt32BE(pos);
    assert.equal(trailer.toString("latin1", pos + 4, pos + 8), "tfra");
    assert.equal(trailer.readUInt8(pos + 8), 1);
    assert.equal(trailer.readUInt32BE(pos + 16), 0);
    assert.ok(n && n <= moofs.size && length === 24 + n * 19 && pos + length <= end);
    let last = -1, above4GiB = 0, above8GiB = 0;
    for (let i = 0; i < n; ++i) {
      const offset = Number(trailer.readBigUInt64BE(pos + 32 + i * 19));
      assert.ok(offset > last && moofs.has(offset), "Missing, wrapped or unordered movie fragment");
      if (offset >= 2 ** 32) ++above4GiB;
      if (offset >= 2 ** 33) ++above8GiB;
      last = offset;
    }
    if (chaptered && tracks.length === 2) {
      // All 255 timed text samples are emitted with the first fragment.
      assert.equal(n,1);
      assert.equal(last,moofs.values().next().value);
      assert.equal(trailer.readBigUInt64BE(pos+24),0n);
    } else assert.ok(above4GiB > 0);
    if (nearTen) {
      assert.equal(n,moofs.size,"Every video and audio fragment needs a seek entry");
      assert.ok(above8GiB > 0,"No seek entry found beyond 8 GiB");
    }
    tracks.push({ id: trailer.readUInt32BE(pos + 12), entries: n, above4GiB, ...(nearTen ? {above8GiB} : {}), last });
    pos += length;
  }
  assert.deepEqual(tracks.map(t => t.id), chaptered ? [1,2,3] : [1,2]);
  return { tracks, fragments: moofs.size, boxes: count, trailerBytes: trailer.length,
    headersAndTrailerSha256: digest.digest("hex") };
}

// Separate from the high-rate (QP 17) negative and experimental probe.
// This fixture exercises the released 2 MiB probe AND the 256 KiB slot.
// The opening is independently checked before creating any large file.
export const slotSeed = Object.freeze({
  qp: "31", seconds: 1104, seedBytes: 4885892,
  sha256: "1f681920dee7f2fa68db0e6735917d3d965f9f9939122b84a3bfb5947424ce92",
  control: "29ca2ecf7b31883b3049cdb6f4ae7fe899d3d96a2e9b36007cf0e79923713644",
});

export function checkSlotStart(packets) {
  assert.equal(packets.length, 12);
  let firstEight = 0;
  for (const [i,p] of packets.entries()) {
    assert.deepEqual([p.pts,p.dts,p.duration], [40*i,40*i,40]);
    assert.ok(Number.isSafeInteger(Number(p.size)) && Number(p.size) > 0);
    if (i < 8) firstEight += Number(p.size);
  }
  assert.ok(firstEight < 2 * 1024 * 1024);
  return firstEight;
}

export async function generateAvcScale(runtime, startupOnly = false, slot = false, nearTen = false, chaptered = false) {
  assert.ok(!chaptered || (slot && !startupOnly && !nearTen));
  assert.ok(typeof nearTen==="boolean" && (!nearTen || slot));
  assert.ok(!slot || !startupOnly);
  const { directory, env } = runtime;
  const disk = await statfs(directory);
  assert.ok(disk.bavail * disk.bsize >= (nearTen ? 32 : 24) * 1024 ** 3);
  const options = { cwd: directory, env, windowsHide: true, timeout: 480000, maxBuffer: 65536 };
  const ffmpeg = async args => {
    const { stderr } = await run("ffmpeg", ["-v", "error", "-nostdin", "-n", ...args], options);
    assert.equal(stderr.trim(), "");
  };
  // A closed, independently decodable one-second GOP. Repetition is only
  // for fixture generation. No padding, sparse data or recycled audio.
  const seed = "within-test-avc-gop.mkv";
  const seedRecipe = ["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25:d=1,noise=alls=36:allf=t+u:all_seed=3721",
    "-c:v", "libx264", "-threads:v", "1", "-preset", "ultrafast", "-qp", slot ? slotSeed.qp : "17", "-bf", "0", "-g", "25",
    "-sc_threshold", "0", "-fflags", "+bitexact", "-f", "matroska", seed];
  await ffmpeg(seedRecipe);
  const seedFile = path.join(directory, seed);
  try {
    const seedBytes = (await lstat(seedFile)).size;
    assert.ok(seedBytes > 2 ** 22 && seedBytes < 32 * 1048576);
    // Last whole GOP that fits the existing public ceiling *with* a chapter table.
    const seconds = chaptered ? slotSeed.seconds-1 :
      startupOnly ? 2 : nearTen ? nearTenSeconds : slot ? slotSeed.seconds : Math.ceil(5350000000 / seedBytes) + 1;
    const makeRecipe = (seconds, name) => ["-stream_loop", String(seconds - 1), "-i", seed, "-f", "lavfi", "-i",
      "aevalsrc=0.25*sin(440*2*PI*t)|0.4*sin(740*2*PI*t):s=48000:d=" + seconds,
      "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-c:v", "copy",
      "-c:a", "aac", "-threads:a", "1", "-b:a", "192k", "-metadata:s:a:0", "language=eng",
      "-fflags", "+bitexact", "-f", "matroska", name];
    let slotControl;
    if (slot) {
      assert.equal(seedBytes,slotSeed.seedBytes);
      const seedHash = await hashLocalFile(seedFile);
      assert.equal(seedHash,slotSeed.sha256);
      const sample = "within-test-slot-opening.mkv", short = path.join(directory,sample);
      await ffmpeg(makeRecipe(2,sample));
      try {
        const digest = await hashLocalFile(short);
        assert.equal(digest,slotSeed.control);
        const {stdout,stderr} = await run("ffprobe", ["-v","error","-probesize","2097152","-analyzeduration","2000000",
          "-select_streams","v:0","-show_packets","-read_intervals","%+#12","-show_entries","packet=pts,dts,duration,size",
          "-of","json",sample],options);
        assert.equal(stderr.trim(),"");
        const packets = JSON.parse(stdout).packets;
        slotControl = {seedHash, digest, packets, firstEightBytes:checkSlotStart(packets)};
      } finally { await unlink(short); }
    }
    const name = nearTen ? nearTenName : trialName;
    const recipe = makeRecipe(seconds,name);
    if (chaptered) {
      const { chapterInput } = await import("./avc-chapter-stress.mjs");
      recipe.splice(recipe.indexOf("-map"),4,...await chapterInput(runtime,seconds));
      // -map_metadata -1 also drops the titles of explicitly mapped chapters.
      // The generated ffmetadata input has chapter titles and no global tags.
      const metadataIndex=recipe.indexOf("-map_metadata");
      assert.equal(recipe[metadataIndex+1],"-1");
      recipe[metadataIndex+1]="2";
    }
    await ffmpeg(recipe);
    const file = path.join(directory, name), bytes = (await lstat(file)).size;
    assert.ok(startupOnly ? bytes > 8 * 1048576 && bytes <= 64 * 1048576 :
      nearTen ? bytes >= 10_000_000_000 && bytes < 10_150_000_000 : bytes >= 5350000000 && bytes < 5550000000);
    console.log(JSON.stringify({ phase: "source-validation", bytes, seconds }));
    const input = { name, fixture: startupOnly ? "synthetic-720p-startup" : "synthetic-720p-stereo-5gb",
      seedBytes, seedRecipe, recipe, seconds, sha256: await hashLocalFile(file), stress: true, scaled: !startupOnly };
    if (slot) {
      assert.ok(bytes >= 5400000000);
      if (chaptered) {
        assert.ok(bytes>5415516918 && bytes<=5420421371);
        input.chapterFixtureBytes=bytes;
      }
      input.slotControl = slotControl;
      input.fixture = nearTen ? "synthetic-720p-slot-10gb" : "synthetic-720p-slot-5gb";
      if (nearTen) input.nearTen = true;
    } else if (!startupOnly) {
      assert.equal(input.sha256, "91893be1bef895ec3e6023a2b0fcd1fa1a0d229e04d80481ab41b03f6baa790b");
    } else {
      input.probes = [];
      for (const limit of [2097152, 3145728, 4194304, 5000000]) {
        const { stdout, stderr } = await run("ffprobe", ["-v", "error", "-probesize", String(limit),
          "-analyzeduration", "2000000", "-select_streams", "v:0", "-show_packets", "-read_intervals", "%+#13",
          "-show_entries", "packet=pts,dts,duration,size,data_hash", "-show_data_hash", "sha256", "-of", "json", trialName], options);
        assert.equal(stderr.trim(), "");
        const packets = JSON.parse(stdout).packets.slice(0, 4);
        assert.deepEqual(packets.map(p => p.pts), [0,40,80,120]);
        input.probes.push({ limit, packets });
      }
      assert.deepEqual(input.probes[3].packets.map(p => p.dts), [0,40,80,120]);
      assert.ok(input.probes[0].packets.slice(0,3).every(p => p.dts === undefined));
    }
    return input;
  } finally { await unlink(seedFile); }
}

export function trialPolicy(source, size, nearTen = false) {
  assert.equal(typeof nearTen,"boolean");
  assert.ok(Number.isSafeInteger(size) && (nearTen ? size >= 10_000_000_000 && size < 10_150_000_000 :
    size >= 5350000000 && size < 5550000000));
  const before = "f.size > AVC_MP4_LIMIT";
  assert.equal(source.split(before).length, 2);
  assert.match(source, /const AVC_MP4_LIMIT = 163_327_853;/);
  return source.replace(before, "(" + before + " && f.size !== " + size + ")");
}

export async function buildAvcTrial(root, runtime, size, nearTen = false) {
  const { directory, env } = runtime;
  assert.equal(path.dirname(directory), path.join(root, "work"));
  assert.equal(await realpath(directory), directory);
  assert.match(path.basename(directory), /^mkv-static-delivery-[a-zA-Z0-9]{6}$/);
  const candidate = path.join(directory, "source");
  await mkdir(candidate);
  const options = { cwd: root, env, windowsHide: true, timeout: 30000, maxBuffer: 4 * 1048576 };
  const files = (await run("git", ["ls-files", "-z", "--", "lib", "workers", "worker", "app", "build", "public",
    "package.json", "vite.config.ts", "tsconfig.json", ".openai/hosting.json", "postcss.config.mjs", "next.config.ts",
    "scripts/lib/mpeg2-split-*.mjs"], options)).stdout.split("\0").filter(Boolean);
  assert.ok(files.includes(policy) && files.length < 700);
  const pins = {};
  let total = 0;
  for (const name of files) {
    assert.ok(!path.isAbsolute(name) && !name.split("/").includes(".."));
    const src = path.join(root, name), dest = path.join(candidate, name);
    assert.equal(await realpath(src), src);
    const info = await lstat(src);
    assert.ok(info.isFile() && (total += info.size) <= 512 * 1048576);
    await mkdir(path.dirname(dest), { recursive: true });
    if (name === policy) await writeFile(dest, trialPolicy(await readFile(src, "utf8"), size,nearTen), { flag: "wx" });
    else await copyFile(src, dest);
    pins[name] = await hashLocalFile(dest);
  }
  const preload = pathToFileURL(path.join(root, "scripts/lib/hidden-unit-subprocesses.mjs")).href;
  await run(process.execPath, [path.join(root, "node_modules/vinext/dist/cli.js"), "build"], {
    ...options, cwd: candidate, env: { ...env, NODE_OPTIONS: "--import=" + preload, npm_config_offline: "true",
      WRANGLER_SEND_METRICS: "false", NEXT_TELEMETRY_DISABLED: "1", WITHIN_LOCAL_MKV_PICKER: "0" }, timeout: 180000,
  });
  const staged = await stageAvcMp4(candidate);
  assert.deepEqual(staged, await stageAvcMp4(root));
  const site = path.join(directory, "site");
  await assert.rejects(lstat(site), { code: "ENOENT" });
  assert.equal(await realpath(path.join(candidate, "dist")), path.join(candidate, "dist"));
  await rename(path.join(candidate, "dist"), site);
  return { ...staged, privateOnly: true, trialBytes: size, publicLimitChanged: false,
    trialPolicySha256: pins[policy], sourceDigest: sha(JSON.stringify(pins)), sourceCount: files.length };
}
