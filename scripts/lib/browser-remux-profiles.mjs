import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sha = data => createHash("sha256").update(data).digest("hex");

// Browser-only combinations do not alter a byte of the old native build.
// Bind both halves to the exact released engine and two declared routes.
export function browserRemuxProfiles(manifestSource, buildScript, registry) {
  const extra = JSON.parse(readFileSync(new URL("../../media/ffmpeg/browser-remux-profiles.json", import.meta.url)));
  const manifest = JSON.parse(manifestSource);
  assert.equal(extra.schemaVersion, 1);
  assert.equal(sha(manifestSource), extra.manifestSha256);
  assert.equal(sha(buildScript), extra.buildScriptSha256);
  const ids = new Set();
  for (const b of extra.bindings) {
    const route = registry.find(p => p.id === b.profileId);
    const source = registry.find(p => p.id === b.sourceProfile);
    const writer = registry.find(p => p.id === b.writerProfile);
    assert.ok(route && source && writer && !ids.has(route.id) && !manifest.profiles.includes(route.id));
    assert.equal(route.input, source.input);
    assert.equal(route.output, writer.output);
    for (const p of [route, source, writer]) {
      assert.equal(p.engine, "ffmpeg-remux");
      assert.equal(p.route, "stream-copy");
      if (p !== route) assert.ok(manifest.profiles.includes(p.id));
    }
    assert.ok(manifest.enabledDemuxers.includes(b.demuxer));
    assert.ok(manifest.enabledMuxers.includes(b.muxer));
    if (b.profileId === "mp4-to-ivf") {
      assert.equal(b.nativeProfile, 38);
      assert.equal(b.parser, undefined);
      assert.deepEqual(b.bitstreamFilters, ["av1_frame_merge", "vp9_superframe"]);
      for (const filter of b.bitstreamFilters) assert.ok(manifest.enabledBitstreamFilters.includes(filter));
    } else assert.ok(manifest.enabledParsers.includes(b.parser));
    assert.ok(manifest.modules.some(m => m.name === b.module && m.profiles.includes("stream-copy")));
    ids.add(b.profileId);
  }
  return ids;
}
