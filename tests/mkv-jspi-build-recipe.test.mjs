import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deriveMkvEditListBuildRecipe } from "../media/ffmpeg/mkv-edit-list-build-recipe.mjs";
import { deriveMkvJspiHostedBuilder, deriveMkvJspiLink, deriveMkvDualLinkRecipe } from "../scripts/lib/mkv-jspi-build-recipe.mjs";
import { deriveMkvUnsharedLibraries, deriveMkvUnsharedLink, verifyMkvUnsharedLibraryConfig } from "../scripts/lib/mkv-unshared-link.mjs";
import { makeH264ProbeDecoderLibraries } from "../media/ffmpeg/mkv-h264-probe-decoder-candidate.mjs";

const here = name => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("dual native recipe preserves the exact Asyncify link and shares its already built library and wrapper", async () => {
  const base = deriveMkvEditListBuildRecipe(await here("media/ffmpeg/reproduce-nondocker.sh"), { exactAac: true }).generated;
  const dual = deriveMkvDualLinkRecipe(base);
  const extra = '  "${WITHIN_MKV_JSPI_NODE:?}" "${WITHIN_MKV_JSPI_LINK_HELPER:?}" --prepare-link "${BUILD_ROOT}" "${OUTPUT_ROOT}"\n' +
    '  WITHIN_BUILD_CORE_FILTER=within-direct ./build-remux-jspi.sh\n';
  const preflight = '"${WITHIN_MKV_JSPI_NODE:?}" "${WITHIN_MKV_JSPI_LINK_HELPER:?}" --verify-node-pin\n';
  assert.equal(dual.generated.split(extra).length, 2);
  assert.equal(dual.generated.split(preflight).length, 2);
  assert.equal(dual.generated.replace(extra, "").replace(preflight, ""), base);
  assert.ok(dual.generated.indexOf(preflight) > dual.generated.indexOf('  export PATH="$(dirname "${EMSDK_NODE}"):${PATH}"'));
  assert.ok(dual.generated.indexOf(preflight) < dual.generated.indexOf('assert_work_path "${BUILD_ROOT}"'));
  assert.ok(dual.generated.indexOf(extra) > dual.generated.indexOf('  cp -- "${BUILD_ROOT}/ffmpeg/COPYING.LGPLv3"'));
  assert.throws(() => deriveMkvDualLinkRecipe(base + "\n"));
});

test("the nested build helper is bound to the workflow Node after Emscripten changes PATH", async () => {
  const driver = await here("scripts/build-mkv-jspi-candidate.mjs");
  assert.match(driver, /const workflowNode = await realpath\(process\.execPath\)/);
  assert.match(driver, /WITHIN_MKV_JSPI_NODE: workflowNode/);
  assert.match(driver, /assert.equal\(process\.version, "v24\.7\.0"/);
});

test("only browser suspension and candidate output directory change, not ABI, threads, I/O, or memory settings", async () => {
  const source = await here("media/ffmpeg/build-remux.sh"), a = deriveMkvJspiLink(source);
  assert.equal(a.codecOrMemoryLimitsChanged, false);
  const flags = /^[\s]*-s(?:ASYNCIFY(?:_STACK_SIZE|_IMPORTS)?|JSPI(?:_EXPORTS|_IMPORTS)?)=.*\n/gm;
  assert.equal(a.generated.replace(flags, "").replace("OUTPUT=/out/jspi\n", "OUTPUT=/out\n"), source.replace(flags, ""));
  assert.match(a.generated, /-sJSPI_EXPORTS='\["within_remux"\]'/);
  assert.match(a.generated, /-sJSPI_IMPORTS='\["within_input_read","within_output_write","within_output_truncate","within_output_flush"\]'/);
  assert.doesNotMatch(a.generated, /-sASYNCIFY/);
  assert.throws(() => deriveMkvJspiLink(source.replace("1048576", "2097152")));
});

test("the hosted-only builder derives without editing the preserved public native sources", async () => {
  const base = await here("media/ffmpeg/build-mkv-edit-list-candidate.mjs"), { generated } = deriveMkvJspiHostedBuilder(base);
  assert.equal((generated.match(/from "\.\.\/\.\.\/media\/ffmpeg\/mkv-/g) ?? []).length, 8);
  assert.match(generated, /assert\.equal\(process\.env\.GITHUB_JOB, "corrected-mkv-jspi"\)/);
  assert.match(generated, /assert\.equal\(process\.env\.GITHUB_REF, "refs\/heads\/media-options"\)/);
  assert.match(generated, /assert\.deepEqual\(await published\(\), release/);
  assert.match(generated, /await writeFile\(path\.join\(handoff, "mkv-edit-list-build-proof\.json"\)/);
  assert.match(generated, /path\.join\(ciRoot, "mkv-jspi-artifacts"\)/);
  assert.doesNotMatch(generated, /WITHIN_MKV_TIMELINE_SCRIPT_DIR: import\.meta\.dirname/);
  assert.throws(() => deriveMkvJspiHostedBuilder(base.replace("refs/heads/main", "refs/heads/user")));
});

test("unshared JSPI recompiles the exact copy-only component recipe rather than relinking pthread objects", async () => {
  const baseLibraries = await here("media/ffmpeg/build-libraries.sh");
  assert.throws(() => deriveMkvUnsharedLibraries(baseLibraries), /DECODER_CONFIGURE_FLAGS/);
  const sharedLibraries = makeH264ProbeDecoderLibraries(Buffer.from(baseLibraries)).generated;
  const configure = deriveMkvUnsharedLibraries(sharedLibraries);
  assert.ok(configure.exactReverse);
  assert.match(configure.generated, /--disable-pthreads/);
  assert.match(configure.generated, /--enable-decoder=h264/);
  assert.doesNotMatch(configure.generated, / -pthread\b/);

  const sharedLink = deriveMkvJspiLink(await here("media/ffmpeg/build-remux.sh")).generated;
  const unsharedLink = deriveMkvUnsharedLink(sharedLink);
  assert.ok(unsharedLink.exactReverse);
  assert.match(unsharedLink.generated, /OUTPUT=\/out\/unshared/);
  assert.match(unsharedLink.generated, /-sIMPORTED_MEMORY=1/);
  assert.match(unsharedLink.generated, /build_selected_core within-direct 1 0 0 1048576/);
  for (const anchor of ["initial_memory=25165824", "maximum_memory=67108864", "growth_step=4194304", "-sSTACK_SIZE=1048576"])
    assert.ok(unsharedLink.generated.includes(anchor));
  assert.deepEqual(unsharedLink.generated.match(/-sJSPI.*$/gm), sharedLink.match(/-sJSPI.*$/gm));
  assert.doesNotMatch(unsharedLink.generated, /lib(?:vpx|mp3lame|opus)\.a|-pthread|-sPTHREAD_POOL_/);
  assert.throws(() => deriveMkvUnsharedLink(sharedLink.replace("-pthread", "-Wl,changed")), /audited unshared build anchor/);

  const recipe = deriveMkvEditListBuildRecipe(await here("media/ffmpeg/reproduce-nondocker.sh"), { exactAac: true }).generated;
  const { generated } = deriveMkvDualLinkRecipe(recipe, { unshared: true });
  assert.match(generated, /build-remux-jspi\.sh\n[^\n]+--prepare-unshared "\$\{BUILD_ROOT\}" "\$\{OUTPUT_ROOT\}"\n  \(cd ffmpeg && emmake make distclean\)\n  WITHIN_MP4_COPY_ONLY=1 \.\/build-libraries-unshared\.sh\n[^\n]+--verify-unshared-config[^\n]+\n  WITHIN_BUILD_CORE_FILTER=within-direct \.\/build-remux-unshared\.sh/);
  const hosted = deriveMkvJspiHostedBuilder(await here("media/ffmpeg/build-mkv-edit-list-candidate.mjs"), { unshared: true });
  assert.match(hosted.generated, /deriveMkvDualLinkRecipe\(generated, \{ unshared: true \}\)/);
  assert.match(hosted.generated, /path\.join\(ciRoot, "mkv-unshared-artifacts"\)/);
});

test("the unshared candidate rejects threaded FFmpeg and any changed codec/component flag", () => {
  const inventory = Buffer.from("#define CONFIG_H264_DECODER 1\n");
  const config = "#define HAVE_PTHREADS 0\n#define HAVE_THREADS 0\n";
  verifyMkvUnsharedLibraryConfig(inventory, Buffer.from(inventory), config);
  assert.throws(() => verifyMkvUnsharedLibraryConfig(inventory, Buffer.from("#define CONFIG_H264_DECODER 0\n"), config), /match the threaded control/);
  assert.throws(() => verifyMkvUnsharedLibraryConfig(inventory, inventory, config.replace("THREADS 0", "THREADS 1")));
  assert.throws(() => verifyMkvUnsharedLibraryConfig(inventory, inventory, config.replace("HAVE_THREADS 0", "HAVE_THREADS 1")));
});
