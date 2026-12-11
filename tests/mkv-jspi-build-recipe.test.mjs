import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deriveMkvEditListBuildRecipe } from "../media/ffmpeg/mkv-edit-list-build-recipe.mjs";
import { deriveMkvJspiHostedBuilder, deriveMkvJspiLink, deriveMkvDualLinkRecipe } from "../scripts/lib/mkv-jspi-build-recipe.mjs";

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
