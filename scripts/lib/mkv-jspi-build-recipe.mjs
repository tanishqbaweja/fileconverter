// Private, two-link experiment. No generated code is used by the released app.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeVpxJspiLink } from "../../media/ffmpeg/vpx-jspi-candidate.mjs";

export const MKV_JSPI_PARENT_BUILDER = "9112ba13b804ad275cd7e3597d4718bbfcc727b0caf3d348a649c1c0f6682404";
export const MKV_JSPI_PARENT_RECIPE = "987e0817360f54d388eaa13af86009c9b656a6a59a56cb0b13dae6ec7f9f2801";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function guardedReplace(source, edits) {
  const replace = (text, from, to) => {
    assert.equal(text.split(from).length, 2, "Expected exactly one audited native-build anchor");
    return text.replace(from, () => to);
  };
  const generated = edits.reduce((text, [from, to]) => replace(text, from, to), source);
  assert.equal(edits.toReversed().reduce((text, [from, to]) => replace(text, to, from), generated), source);
  return { generated, sha256: sha(generated), reversible: true };
}

export function deriveMkvJspiLink(source) {
  // This link script is byte-identical in the VPX and corrected direct MKV
  // builders. Only its four browser-I/O suspensions change mechanism here.
  const jspi = makeVpxJspiLink(source);
  const results = guardedReplace(jspi.generated, [["\nOUTPUT=/out\n", "\nOUTPUT=/out/jspi\n"]]);
  return { generated: results.generated, sha256: results.sha256, parentSha256: jspi.parentSha256, reversible: true,
    changedFlags: ["ASYNCIFY", "ASYNCIFY_STACK_SIZE", "ASYNCIFY_IMPORTS", "JSPI", "JSPI_EXPORTS", "JSPI_IMPORTS"],
    isolatedOutputDirectory: true, codecOrMemoryLimitsChanged: false };
}

export function deriveMkvDualLinkRecipe(asyncifyRecipe, { unshared = false } = {}) {
  assert.equal(sha(asyncifyRecipe), MKV_JSPI_PARENT_RECIPE);
  const boundary = '  cp -- "${BUILD_ROOT}/ffmpeg/COPYING.LGPLv3" "${OUTPUT_ROOT}/LICENSE.ffmpeg-lgpl3"\n';
  const sdkPathBoundary = '  export PATH="$(dirname "${EMSDK_NODE}"):${PATH}"\nfi\n';
  const helper = '"${WITHIN_MKV_JSPI_NODE:?}" "${WITHIN_MKV_JSPI_LINK_HELPER:?}"';
  const unsharedBuild = unshared ? `  ${helper} --prepare-unshared "\${BUILD_ROOT}" "\${OUTPUT_ROOT}"\n` +
    '  (cd ffmpeg && emmake make distclean)\n' +
    '  WITHIN_MP4_COPY_ONLY=1 ./build-libraries-unshared.sh\n' +
    `  ${helper} --verify-unshared-config "\${BUILD_ROOT}" "\${OUTPUT_ROOT}"\n` +
    '  WITHIN_BUILD_CORE_FILTER=within-direct ./build-remux-unshared.sh\n' : "";
  return guardedReplace(asyncifyRecipe, [
    [sdkPathBoundary, sdkPathBoundary + `${helper} --verify-node-pin\n`],
    [boundary, boundary + `  ${helper} --prepare-link "\${BUILD_ROOT}" "\${OUTPUT_ROOT}"\n` +
      '  WITHIN_BUILD_CORE_FILTER=within-direct ./build-remux-jspi.sh\n' + unsharedBuild],
  ]);
}

export function deriveMkvJspiHostedBuilder(source, { unshared = false } = {}) {
  assert.equal(sha(source), MKV_JSPI_PARENT_BUILDER);
  const start = 'const root = path.resolve(import.meta.dirname, "../.."), work = path.join(root, "work");';
  const imports = [...source.matchAll(/from "\.\/(mkv-[a-z0-9-]+\.mjs)";/g)].map(match =>
    [match[0], `from "../../media/ffmpeg/${match[1]}";`]);
  assert.equal(imports.length, 8);
  return guardedReplace(source, [...imports,
    [start, 'import { deriveMkvDualLinkRecipe } from "../../scripts/lib/mkv-jspi-build-recipe.mjs";\n' + start +
      '\nconst sourceDirectory = path.join(root, "media/ffmpeg");'],
    ['path.join(import.meta.dirname, "patches")', 'path.join(sourceDirectory, "patches")'],
    ['await readBounded(import.meta.dirname, "h264-startup-dts.h"', 'await readBounded(sourceDirectory, "h264-startup-dts.h"'],
    ['await readBounded(import.meta.dirname, "h264-startup-prefix.inc", 16384)) : derived',
      'await readBounded(sourceDirectory, "h264-startup-prefix.inc", 16384)) : derived'],
    ['makeHevcKnownDtsPrefix(await readBounded(import.meta.dirname,', 'makeHevcKnownDtsPrefix(await readBounded(sourceDirectory,'],
    ['path.join(import.meta.dirname, "reproduce-nondocker.sh")', 'path.join(sourceDirectory, "reproduce-nondocker.sh")'],
    ['WITHIN_MKV_TIMELINE_SCRIPT_DIR: import.meta.dirname,', 'WITHIN_MKV_TIMELINE_SCRIPT_DIR: sourceDirectory,'],
    ['assert.ok(["refs/heads/main", "refs/heads/media-options"].includes(process.env.GITHUB_REF));',
      'assert.equal(process.env.GITHUB_REF, "refs/heads/media-options");'],
    ['assert.equal(process.env.GITHUB_JOB, "corrected-mkv-reproduction");', 'assert.equal(process.env.GITHUB_JOB, "corrected-mkv-jspi");'],
    ['await writeFile(script, generated, { flag: "wx" });',
      'const dual = deriveMkvDualLinkRecipe(generated' + (unshared ? ', { unshared: true }' : '') + ');\n' +
      '    await writeFile(script, dual.generated, { flag: "wx" });'],
    ['    await writeFile(path.join(handoff, "mkv-edit-list-build-proof.json"), JSON.stringify(report, null, 2) + "\\n", { flag: "wx" });',
      '    await writeFile(path.join(handoff, "mkv-edit-list-build-proof.json"), JSON.stringify(report, null, 2) + "\\n", { flag: "wx" });\n' +
      '    const jspi = path.join(compiled, "jspi"), out = path.join(ciRoot, "mkv-jspi-artifacts");\n' +
      '    assert.equal(await realpath(jspi), jspi);\n' +
      '    assert.deepEqual(await readBounded(jspi, "build-manifest.json", 32768), await readBounded(compiled, "build-manifest.json", 32768));\n' +
      '    await mkdir(out);\n' +
      '    for (const [file, limit] of [["within-direct.mjs", files["within-direct.mjs"]], ["within-direct.wasm", files["within-direct.wasm"]], ["link-proof.json", 4096]])\n' +
      '      await writeFile(path.join(out, file), await readBounded(jspi, file, limit), { flag: "wx" });\n' +
      '    await writeFile(path.join(out, "LICENSE.ffmpeg-lgpl3"), artifacts["LICENSE.ffmpeg-lgpl3"], { flag: "wx" });\n' +
      '    await writeFile(path.join(out, "dual-recipe.sha256"), dual.sha256 + "\\n", { flag: "wx" });' +
      (unshared ? '\n    const detached = path.join(compiled, "unshared"), detachedOut = path.join(ciRoot, "mkv-unshared-artifacts");\n' +
        '    assert.equal(await realpath(detached), detached); await mkdir(detachedOut);\n' +
        '    for (const [file, limit] of [["within-direct.mjs", files["within-direct.mjs"]], ["within-direct.wasm", files["within-direct.wasm"]], ["build-proof.json", 8192]])\n' +
        '      await writeFile(path.join(detachedOut, file), await readBounded(detached, file, limit), { flag: "wx" });\n' +
        '    await writeFile(path.join(detachedOut, "LICENSE.ffmpeg-lgpl3"), artifacts["LICENSE.ffmpeg-lgpl3"], { flag: "wx" });' : '')],
    ['if (args.length === 0) await buildCandidate();\nelse if (args.length === 1 && args[0] === "--verify-hevc-header-reproduction") await buildCandidate(true);\nelse {\n  assert.equal(args.length, 3);\n  assert.ok(["--prepare", "--prepare-mov"].includes(args[0]));\n  await prepare(...args);\n}',
      'assert.deepEqual(args, ["--verify-hevc-header-reproduction"]);\nvoid prepare; // Preparations remain in the original builder.\nawait buildCandidate(true);'],
  ]);
}
