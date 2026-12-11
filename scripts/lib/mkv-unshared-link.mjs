// Private build candidate, not a binary rewrite. Every linked FFmpeg object
// is recompiled without pthreads before the unshared JSPI link.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const sha = value => createHash("sha256").update(value).digest("hex");
const line = text => "    " + text + " " + String.fromCharCode(92) + "\n";
const replace = (source, from, to) => {
  assert.equal(source.split(from).length, 2, "Expected exactly one audited unshared build anchor");
  return source.replace(from, () => to);
};
function derive(source, edits) {
  const generated = edits.reduce((s, [from, to]) => replace(s, from, to), source);
  assert.equal(edits.toReversed().reduce((s, [from, to]) => replace(s, to, from), generated), source);
  return { generated, parentSha256: sha(source), sha256: sha(generated), exactReverse: true };
}

export function deriveMkvUnsharedLibraries(source) {
  assert.match(source, /ENABLED_DEMUXERS=matroska\n  ENABLED_MUXERS=mp4\n  ENABLED_PARSERS=aac,h264,hevc\n  DECODER_CONFIGURE_FLAGS=\(--enable-decoder=h264\)\n  ENABLED_BSFS=aac_adtstoasc/);
  const result = derive(source, [
    ['if [[ "${WITHIN_MP4_COPY_ONLY:-0}" == "1" ]]; then', 'if [[ "${WITHIN_MP4_COPY_ONLY:?}" == "1" ]]; then'],
    ['else\n  ENABLED_DEMUXERS=', 'else\n  exit 2 # This candidate may only link copy-only FFmpeg.\n  ENABLED_DEMUXERS='],
    ["  --enable-pthreads ", "  --disable-pthreads "],
    ["-msimd128 -pthread -I", "-msimd128 -I"],
    ['--extra-ldflags="-O3 -pthread -L', '--extra-ldflags="-O3 -L'],
  ]);
  assert.doesNotMatch(result.generated, /(?:--enable-pthreads| -pthread)/);
  return result;
}

export function deriveMkvUnsharedLink(source) {
  assert.match(source, /^OUTPUT=\/out\/jspi$/m);
  assert.match(source, /build_selected_core within-direct 1 0 0 1048576/);
  const dropped = ["vpx", "opencore-amrnb", "mp3lame", "opus", "vorbisenc", "vorbis", "ogg"];
  // Copy-only FFmpeg has no external codec enabled. Never extract unrelated
  // libraries that were built as part of the threaded control recipe.
  const external = dropped.map(name => line('"${PREFIX}/lib/lib' + name + '.a"')).join("");
  const result = derive(source, [
    ["\nOUTPUT=/out/jspi\n", "\nOUTPUT=/out/unshared\n"],
    ['CORE_FILTER="${WITHIN_BUILD_CORE_FILTER:-all}"', 'CORE_FILTER=within-direct'],
    [line('"${theora_libraries[@]}"') + external, line("-sIMPORTED_MEMORY=1")],
    [line("-msimd128") + line("-pthread") + line('-sPTHREAD_POOL_SIZE="${pthread_pool_size}"') + line("-sPTHREAD_POOL_SIZE_STRICT=2"), line("-msimd128")],
  ]);
  assert.doesNotMatch(result.generated, /(?:-pthread|-sPTHREAD_POOL_)/);
  return result;
}

export function verifyMkvUnsharedLibraryConfig(before, after, config) {
  assert.ok(before.length > 0 && before.length <= 512 * 1024);
  assert.deepEqual(after, before, "Every compiled FFmpeg component flag must match the threaded control");
  assert.match(config, /^#define HAVE_PTHREADS 0$/m);
  assert.match(config, /^#define HAVE_THREADS 0$/m);
}
