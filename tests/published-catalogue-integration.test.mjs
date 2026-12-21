import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { createElement, memo, useMemo } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { build } from "esbuild";
import { conversionProfiles, formatById } from "../lib/capability-registry.ts";
import { MKV_HEVC_ID } from "../lib/mkv-hevc-limit.ts";
import { MKV_TRANSPORT_ID } from "../lib/mkv-transport-limit.ts";
import { MP4_IVF_LABEL, MP4_IVF_LIMIT_LABEL } from "../lib/mp4-ivf.ts";
import { MKV_WEBM_COPY_ID } from "../lib/mkv-webm-limit.ts";
import { readPreCatalogueUi } from "./helpers/historical-published-ui.mjs";
import { preTimedTextIntegration } from "../scripts/lib/reviewed-timed-text-integration.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const normalize = text => text.replaceAll("\r\n", "\n");
const app = normalize(await readFile("app/converter/ConverterApp.tsx", "utf8"));
const reviewedUi = "71011623a7eb4ba5e346dbfb13f7c895fc6d1624";
const codeOwnerApp = normalize(preTimedTextIntegration("app/converter/ConverterApp.tsx", readArchivedGitSource(reviewedUi, "app/converter/ConverterApp.tsx")).toString());
const oldApp = normalize(await readPreCatalogueUi("app/converter/ConverterApp.tsx"));
const component = normalize(await readFile("app/converter/PublishedFormatsCatalogue.tsx", "utf8"));
const oldComponent = normalize(await readPreCatalogueUi("app/converter/PublishedFormatsCatalogue.tsx"));
const model = await build({ entryPoints: ["lib/published-catalogue.ts"], bundle: true, format: "esm", write: false });
const { cataloguePage, CATALOGUE_QUERY_LIMIT } = await import("data:text/javascript;base64," + Buffer.from(model.outputFiles[0].contents).toString("base64"));
const published = conversionProfiles.filter(profile => profile.public && profile.automatedTestStatus === "passed");
const compile = source => ts.transpileModule(source, { fileName: "catalogue.tsx", compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
const requireJsx = name => { assert.equal(name, "react/jsx-runtime"); return jsxRuntime; };
const articleHtml = html => (html.match(/<article\b[^>]*>[\s\S]*?<\/article>/g) ?? []).map(card =>
  card.replace(/ data-profile-id="[^"]+"/, "").replaceAll("<!-- -->", ""));

test("route memory label identifies recorded Chrome scope and never certifies this browser/version or pretends to be live measurement", () => {
  assert.ok(app.includes('selectedProfile.automatedTestStatus === "passed" &&'));
  assert.ok(app.includes("selectedProfile.maxTestedBytes != null"));
  assert.ok(app.includes("Recorded Chrome tests: valid output and complete-process-tree memory checks through ${formatBytes(selectedProfile.maxTestedBytes)}."));
  assert.ok(app.includes("Not a certification of this browser/version or a live memory measurement."));
  assert.ok(app.includes("Test-only route: not certified for public use; consult the route limitations and retained test evidence."));
  assert.ok(!app.includes("Correctness and complete-browser memory tested through"));
});

test("archived catalogue integration reverses exact hunks; current app still mounts the bounded component", () => {
  // The historical comparison accepts only these old code-owner edits. Live
  // mounting and memory disclosure are separate current-source checks.
  const codeOwnerEdits = [
    ['  publicProfilesFor,\n  temporarilyWithheldProfilesFor,\n', '  publicProfilesFor,\n'],
    ['  const temporarilyWithheldProfiles = useMemo(\n    () => temporarilyWithheldProfilesFor(inputFormat),\n    [inputFormat],\n  );\n  const audioEncodingOptionsEnabled', '  const audioEncodingOptionsEnabled'],
    ['          {file && !testMode ? temporarilyWithheldProfiles.map(profile => (\n            <div key={profile.id} className="honesty-note" role="status"\n              data-testid="withheld-profile-notice" data-profile-id={profile.id}>\n              <strong>{profile.publicationHold!.title}</strong>\n              <span>{profile.publicationHold!.reason}</span>\n            </div>\n          )) : null}\n\n          {file && svgRasterizationWithheld ? (', '          {file && svgRasterizationWithheld ? ('],
    ['Recorded Chrome tests: valid output and complete-process-tree memory checks through ${formatBytes(selectedProfile.maxTestedBytes)}. Not a certification of this browser/version or a live memory measurement.',
      'Correctness and complete-browser memory tested through ${formatBytes(selectedProfile.maxTestedBytes)}.'],
    ['    [profileId, profiles],\n  );\n  const svgRasterizationWithheld = inputFormat === "svg" && !testMode &&\n    !profiles.some((profile) => profile.id === "svg-to-png");\n', '    [profileId, profiles],\n  );\n'],
    ['          {file && svgRasterizationWithheld ? (\n            <div className="honesty-note" role="status" data-testid="svg-qualification-notice">\n              <strong>SVG-to-PNG is temporarily unavailable.</strong>\n              <span>\n                Its source-built renderer has not passed the full fidelity, memory,\n                and recovery checks. Lossless compression of the original file is\n                still available; it does not rasterize the image.\n              </span>\n            </div>\n          ) : null}\n\n          {file && profiles.length === 0 ? (', '          {file && profiles.length === 0 ? ('],
    ['        (batch.profile.engine.startsWith("ffmpeg-") || batch.profile.id === "svg-to-png") &&',
      '        batch.profile.engine.startsWith("ffmpeg-") &&'],
    ["                      <dt>Peak Wasm</dt>\n                      <dd>\n                        {metrics.svgMemoryObservation\n                          ? metrics.svgMemoryObservation.peakBytes === null\n                            ? \"Unavailable\"\n                            : formatBytes(metrics.svgMemoryObservation.peakBytes)\n                          : metrics.peakWasmMemoryBytes\n                          ? formatBytes(metrics.peakWasmMemoryBytes)\n                          : \"Not used\"}\n                        {Boolean(metrics.svgMemoryObservation?.unavailableObservations) && \" (incomplete)\"}\n                      </dd>","                      <dt>Peak Wasm</dt>\n                      <dd>\n                        {metrics.peakWasmMemoryBytes\n                          ? formatBytes(metrics.peakWasmMemoryBytes)\n                          : \"Not used\"}\n                      </dd>"],
    ['import { PublishedFormatsCatalogue } from "./PublishedFormatsCatalogue";\nimport { ConversionError } from "./ConversionError";\n',
      'import { PublishedFormatsCatalogue } from "./PublishedFormatsCatalogue";\n'],
    ['          {error && !file ? (\n            <ConversionError message={error} />\n',
      '          {error && !file ? (\n            <p className="error" role="alert">\n              {error}\n            </p>\n'],
    ['              {error ? (\n                <ConversionError message={error} />\n',
      '              {error ? (\n                <p className="error" role="alert">\n                  {error}\n                </p>\n'],
    ['  audioCompressionForCodec,\n  automaticVorbisQualityNotice,\n', '  audioCompressionForCodec,\n'],
    ['                              ? automaticVorbisQualityNotice(selectedProfile?.id, "automatic")\n                                ? "Automatic (Vorbis quality 7)"\n                                : "Automatic (fastest certified)"\n',
      '                              ? "Automatic (fastest certified)"\n'],
    ['                  </div>\n                  {automaticVorbisQualityNotice(selectedProfile?.id, audioOptions.quality) ? (\n                    <p data-testid="audio-automatic-quality-notice" role="status">\n                      {automaticVorbisQualityNotice(selectedProfile?.id, audioOptions.quality)}\n                    </p>\n                  ) : null}\n                </fieldset>\n              ) : null}\n\n              {videoEncodingOptionsEnabled ? (',
      '                  </div>\n                </fieldset>\n              ) : null}\n\n              {videoEncodingOptionsEnabled ? ('],
    ['            <strong>App-owned temporary storage</strong>\n            <p data-testid="opfs-private-mode-notice">\n              Use a normal browser window for large jobs. Private/Incognito\n              browser storage can be RAM-backed and is not qualified for\n              large-file temporary storage. Your files still stay on this device.\n            </p>\n',
      '            <strong>App-owned temporary storage</strong>\n'],
    ['    supportsVideoEncodingOptions(selectedProfile);\n  const privateMpeg2Options = selectedProfile?.id === MPEG2_JOB_PROFILE;\n',
      '    supportsVideoEncodingOptions(selectedProfile);\n'],
    ['              {videoEncodingOptionsEnabled ? (\n                <fieldset\n                  data-testid="video-encoding-options"\n',
      '              {videoEncodingOptionsEnabled ? (\n                <fieldset\n'],
    ['                    {privateMpeg2Options\n                      ? "Qualification-only controls: automatic retains the current private MPEG-2 policy; broader memory and fidelity gates remain open."\n                      : "Automatic retains the fastest certified profile."} Width and\n',
      '                    Automatic retains the fastest certified profile. Width and\n'],
    ['                        data-testid="video-codec-select"\n                        disabled={privateMpeg2Options}\n', '                        data-testid="video-codec-select"\n'],
    ['                          {privateMpeg2Options ? "MPEG-2 (fixed)" : `Automatic (${selectedProfile?.output === "webm-vp9"\n',
      '                          Automatic ({selectedProfile?.output === "webm-vp9"\n'],
    ['                              : "MPEG-4 Part 2"})`}', '                              : "MPEG-4 Part 2"})'],
    ['                        {privateMpeg2Options ? null : selectedProfile?.output === "ogv" ? (', '                        {selectedProfile?.output === "ogv" ? ('],
    ['                        <option value="automatic">{privateMpeg2Options ? "Automatic" : "Automatic (fastest certified)"}</option>',
      '                        <option value="automatic">Automatic (fastest certified)</option>'],
    ['                        <option value="higher">{privateMpeg2Options ? "Higher quality" : "Higher visual quality"}</option>',
      '                        <option value="higher">Higher visual quality</option>'],
    ['import { createMpeg2CompiledCoreSlot } from "../../lib/mpeg2-compiled-core";\nimport { MPEG2_JOB_PROFILE } from "../../lib/mpeg2-stage-policy";\n',
      'import { createMpeg2CompiledCoreSlot } from "../../lib/mpeg2-compiled-core";\n'],
    ['          batch.profile.id !== "m2v-to-ogv" &&\n          batch.profile.id !== MPEG2_JOB_PROFILE\n',
      '          batch.profile.id !== "m2v-to-ogv"\n'],
    ['      if (batch.testMode && !batch.testDirectoryMode && batch.profile.id !== MPEG2_JOB_PROFILE) {',
      '      if (batch.testMode && !batch.testDirectoryMode) {'],
    ['      destinationDirectoryHandle: testDirectoryMode || (testMode && selectedProfile.id === MPEG2_JOB_PROFILE)\n',
      '      destinationDirectoryHandle: testDirectoryMode\n'],
    ['  if (action === "reject") return "Reject";\n  if (action === "verify") return "Native check";\n',
      '  if (action === "reject") return "Reject";\n'],
    ['import { createStagedWorkerCoordinator } from "../../lib/staged-worker-coordinator";\nimport { createVpxCompiledCoreSlot } from "../../lib/vpx-compiled-core";\nimport { createMpeg2CompiledCoreSlot } from "../../lib/mpeg2-compiled-core";\n',
      'import { createStagedWorkerCoordinator } from "../../lib/staged-worker-coordinator";\n'],
    ['    let replacementTimer = 0;\n    // Retain only immutable static code across coordinator replacement. Worker\n    // instances, memories and all user-file/destination state still retire.\n    const staticCodeSlot = createVpxCompiledCoreSlot();\n    const mpeg2CodeSlot = createMpeg2CompiledCoreSlot();\n',
      '    let replacementTimer = 0;\n'],
    ['        () => new Worker(new URL("../../workers/staged-save.worker.ts", import.meta.url), { name: "within-final-save" }),\n        staticCodeSlot,\n        mpeg2CodeSlot,\n      );',
      '        () => new Worker(new URL("../../workers/staged-save.worker.ts", import.meta.url), { name: "within-final-save" }),\n      );'],
    ['      workerRef.current?.terminate();\n      staticCodeSlot.dispose();\n      mpeg2CodeSlot.dispose();\n      workerRef.current = null;',
      '      workerRef.current?.terminate();\n      workerRef.current = null;'],
  ];
  let withoutCodeOwner = codeOwnerApp;
  for (const [current, historical] of codeOwnerEdits) {
    assert.equal(withoutCodeOwner.split(current).length, 2, "Unique exact code-owner hunk");
    withoutCodeOwner = withoutCodeOwner.replace(current, historical);
  }
  let reconstructed = withoutCodeOwner;
  for (const [current, historical] of [...codeOwnerEdits].reverse()) {
    assert.equal(reconstructed.split(historical).length, 2, "Unique exact reverse code-owner hunk");
    reconstructed = reconstructed.replace(historical, current);
  }
  assert.equal(reconstructed, codeOwnerApp);
  const begin = oldApp.indexOf("  // The compiled registry is immutable; progress must not rebuild its static display.");
  const end = oldApp.indexOf("\n  return (\n    <main>", begin);
  assert.ok(begin > 0 && end > begin);
  const restored = withoutCodeOwner.replace('import { PublishedFormatsCatalogue } from "./PublishedFormatsCatalogue";\n', "")
    .replace('import { isVpxDecoderProfile } from "../../lib/vpx-decoder-policy";\n', "")
    .replace('import { runVpxQualificationJob, validateVpxQualificationRequest } from "../../lib/vpx-qualification-job";\n', "")
    .replace('import { createStagedWorkerCoordinator } from "../../lib/staged-worker-coordinator";\n', "")
    .replace('import { runMpeg2QualificationJob, validateMpeg2QualificationRequest, type Mpeg2QualificationResult } from "../../lib/mpeg2-qualification-job";\n', "")
    .replace('  StartConversionMessage,\n', "")
    .replace('  runQualificationJob: (request: StartConversionMessage) => Promise<Mpeg2QualificationResult>;\n', "")
    .replace('    const lifetime = new AbortController();\n', "")
    .replace(/      runQualificationJob: async request => {[\s\S]*?      },\n(?=      getState:)/, "")
    .replace('      lifetime.abort(new DOMException("Qualification view closed", "AbortError"));\n', "")
    .replace('      const worker = createStagedWorkerCoordinator(\n        () => new Worker(new URL("../../workers/conversion.worker.ts", import.meta.url), { name: "within-conversion" }),\n        () => new Worker(new URL("../../workers/staged-save.worker.ts", import.meta.url), { name: "within-final-save" }),\n      );', '      const worker = new Worker(\n        new URL("../../workers/conversion.worker.ts", import.meta.url),\n        { name: "within-conversion" },\n      );')
    .replace('    if (jobIdRef.current || activeBatchRef.current) return;\n', "")
    .replace('    // Destination preflight above awaits browser APIs. Another start may have\n    // acquired this lifecycle while those checks were pending.\n    if (jobIdRef.current || activeBatchRef.current || workerRef.current !== worker) return;\n', "")
    .replace("  const publishedFormatsSection = <PublishedFormatsCatalogue />;\n", oldApp.slice(begin, end));
  assert.equal(restored, oldApp);
  assert.equal(app.split("<PublishedFormatsCatalogue />").length, 2);
  assert.ok(app.includes("{publishedFormatsSection}"));
});

test("current component reuses only stateless display slots and preserves the tested search/pagination implementation", () => {
  const restored = component.replace("// Bounded registry display. This does not certify a conversion's memory budget.",
    "// Private candidate until full production-browser memory/recovery qualification.")
    .replace('import { MKV_HEVC_ID } from "../../lib/mkv-hevc-limit";\n', "")
    .replace('import { MKV_WEBM_COPY_ID } from "../../lib/mkv-webm-limit";\n', "")
    .replace('import { MKV_TRANSPORT_ID } from "../../lib/mkv-transport-limit";\n', "")
    .replace('import { MP4_IVF_LABEL, MP4_IVF_LIMIT_LABEL } from "../../lib/mp4-ivf";\n', "")
    .replace('profile.id === "mp4-to-ivf" ? MP4_IVF_LABEL : ', "")
    .replace('{profile.id === "mp4-to-ivf" ? MP4_IVF_LIMIT_LABEL : <>\n                ', "")
    .replace('                {profile.maxTestedBytes == null ? "pending" : formatBytes(profile.maxTestedBytes)}\n              </>}', '              {profile.maxTestedBytes == null ? "pending" : formatBytes(profile.maxTestedBytes)}')
    .replace('{profile.id === MKV_HEVC_ID || profile.id === MKV_WEBM_COPY_ID || profile.id === MKV_TRANSPORT_ID || profile.id === "mkv-to-mp4-avc" ? "input limit" : "tested to"}', "tested to")
    .replace("        {/* Display-only slots have no local state; reuse their DOM on pagination. */}\n", "")
    .replace("view.profiles.map((profile, slot) => (", "view.profiles.map(profile => (")
    .replace("<article key={slot} data-profile-id={profile.id}>", "<article key={profile.id} data-profile-id={profile.id}>");
  assert.equal(restored, oldComponent);
  const card = component.slice(component.indexOf("<article "), component.indexOf("</article>") + "</article>".length);
  assert.doesNotMatch(card, /<(?:input|button|select|textarea|[A-Z])\b|\bon[A-Z]\w*=|\bref=|dangerouslySetInnerHTML/);
});

test("all 406 cards retain registry order, four MKV limits and the two MP4 IVF codec limits", () => {
  const tree = ts.createSourceFile("old.tsx", oldApp, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression, formatter;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === "publishedFormatsSection") expression = node.initializer.arguments[0].body.getText(tree);
    if (ts.isFunctionDeclaration(node) && node.name?.text === "formatBytes") formatter = node.getText(tree);
    ts.forEachChild(node, visit);
  };
  visit(tree); assert.ok(expression && formatter);
  const Reference = runInNewContext(compile(`${formatter}\nfunction Reference(){return ${expression};}\nReference;`),
    { exports: {}, conversionProfiles, formatById, require: requireJsx });
  const expected = articleHtml(renderToStaticMarkup(createElement(Reference)));
  const ivfIndex = published.findIndex(p => p.id === "mp4-to-ivf");
  assert.ok(ivfIndex >= 0);
  expected[ivfIndex] = expected[ivfIndex].replace("IVF elementary video (AV1/VP8/VP9)", "IVF video only (AV1/VP9)")
    .replace("tested to 162 MiB", "AV1 ≤ 148,917,852 B · VP9 ≤ 170,007,911 B");
  assert.equal(cataloguePage("mp4-to-ivf vp8", 0).total, 0);
  assert.equal(cataloguePage("mp4-to-ivf av1 vp9", 0).total, 1);
  const limitedIndex = published.findIndex(p => p.id === "mkv-to-hevc");
  const avcIndex = published.findIndex(p => p.id === "mkv-to-mp4-avc");
  assert.match(expected[avcIndex], /tested to 5\.0 GiB/);
  expected[avcIndex] = expected[avcIndex].replace("tested to 5.0 GiB", "input limit 5.0 GiB");
  assert.ok(limitedIndex >= 0);
  assert.match(expected[limitedIndex], /tested to 142 MiB/);
  expected[limitedIndex] = expected[limitedIndex].replace("tested to 142 MiB", "input limit 142 MiB");
  const webmIndex = published.findIndex(p => p.id === "mkv-to-webm-av1");
  assert.ok(webmIndex >= 0);
  assert.match(expected[webmIndex], /tested to 213 MiB/);
  expected[webmIndex] = expected[webmIndex].replace("tested to 213 MiB", "input limit 213 MiB");
  const transportIndex = published.findIndex(p => p.id === MKV_TRANSPORT_ID);
  assert.ok(transportIndex >= 0);
  assert.match(expected[transportIndex], /tested to 140 MiB/);
  expected[transportIndex] = expected[transportIndex].replace("tested to 140 MiB", "input limit 140 MiB");
  const source = component.replace(/^import .*;\n/gm, "").replace("export const PublishedFormatsCatalogue", "const PublishedFormatsCatalogue");
  const code = compile(source + "\nPublishedFormatsCatalogue;");
  const render = (query, page) => {
    let calls = 0;
    const Component = runInNewContext(code, { exports: {}, memo, useMemo, cataloguePage, CATALOGUE_QUERY_LIMIT, formatById, MKV_HEVC_ID, MKV_WEBM_COPY_ID, MKV_TRANSPORT_ID,
      MP4_IVF_LABEL, MP4_IVF_LIMIT_LABEL,
      useState: () => [calls++ === 0 ? query : page, () => {}], require: requireJsx });
    return renderToStaticMarkup(createElement(Component));
  };
  const observed = [];
  for (let page = 0; page < cataloguePage("", 0).pages; page++) {
    const cards = articleHtml(render("", page)); assert.ok(cards.length > 0 && cards.length <= 24); observed.push(...cards);
  }
  assert.equal(expected.length, 406); assert.deepEqual(observed, expected);
  assert.equal(published.some(profile => profile.id === "svg-to-png"), false);
  assert.equal(published.some(profile => profile.id === "opus-to-ogg"), false);
  for (const query of ["PNG", "NO_MATCH_音楽", "   "]) {
    const html = render(query, 0), view = cataloguePage(query, 0);
    assert.equal(articleHtml(html).length, view.profiles.length);
    assert.ok(html.includes("aria-live=\"polite\"")); assert.ok(html.includes('maxLength="128"'));
    assert.equal(view.publishedTotal, published.length);
  }
});

test("historical preimages keep their recorded hashes and cannot silently read current UI", async () => {
  assert.notEqual(app, oldApp); assert.notEqual(component, oldComponent);
  const isolatedProgress = "\n.progress-panel {\n  contain: layout paint;\n", historicalProgress = "\n.progress-panel {\n";
  const liveCss = normalize(await readFile("app/globals.css", "utf8"));
  assert.equal(liveCss.split(isolatedProgress).length - 1, 1);
  const currentCss = normalize(readArchivedGitSource(reviewedUi, "app/globals.css").toString()), oldCss = normalize(await readPreCatalogueUi("app/globals.css"));
  const storageErrorStyles = '\n.conversion-error-summary {\n  margin: 0;\n}\n\n.conversion-error-details summary {\n  cursor: pointer;\n  font-weight: 600;\n}\n\n.conversion-error-details p {\n  margin: 0.5rem 0 0;\n  overflow-wrap: anywhere;\n  white-space: pre-wrap;\n}\n';
  const styleAnchor = '\n.progress-panel {', insertion = storageErrorStyles + styleAnchor;
  assert.equal(currentCss.split(insertion).length, 2, "Unique exact reviewed storage-error style insertion");
  const withoutStorageError = currentCss.replace(insertion, styleAnchor);
  assert.equal(withoutStorageError.replace(styleAnchor, insertion), currentCss);
  const css = withoutStorageError.replace(isolatedProgress, historicalProgress);
  assert.equal(css.replace(historicalProgress, isolatedProgress), withoutStorageError);
  const begin = css.indexOf("\n.catalogue-search {"), end = css.indexOf("\nfooter {", begin);
  assert.ok(begin > 0 && end > begin); assert.equal(css.slice(0, begin) + css.slice(end), oldCss);
  await assert.rejects(readPreCatalogueUi("workers/media-remux.ts"), /three explicit historical UI sources/);
});
