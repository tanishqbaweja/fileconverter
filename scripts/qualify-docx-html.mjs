// Genuine production-browser controls. --scaling adds completed large documents;
// neither mode alone establishes public/full-route qualification.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, readdir, stat, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { zipSync, strToU8 } from "fflate";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { startClassifiedChromiumMemoryMonitor } from "./lib/birth-type-capture.mjs";
import { stableWindow } from "./lib/chromium-private-memory.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { bindOpfsOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./lib/cancel-browser-conversion-before-cleanup.mjs";
import { classifyPrivateRequest } from "./lib/private-browser-request.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { bindLargeDocumentOutputValidationBacking } from "./lib/opfs-output-validation-backing.mjs";
import { DOCX_HTML_SCALING_PLAN as defaultScalingPlan, summarizeDocxHtmlRunMemory, renderDocxHtmlScalingSummary } from "./lib/docx-html-scaling-control.mjs";
import { connectRealmSampler } from "./lib/cdp-realm-memory.mjs";
import { cancelAfterRealBrowserPayload } from "./lib/browser-payload-cancellation.mjs";
import { completeNewBrowserJob, installDocxDestinationObservation, assertDirectDocxCompletion } from "./lib/docx-direct-control.mjs";
import { boundedErrorDetails } from "./lib/bounded-error-details.mjs";
import { createDocxCleanupDiagnostic } from "./lib/docx-cleanup-diagnostic.mjs";
import { cleanupOwnedChromium, queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { DOCX_COLOR_CASES, DOCX_PARAGRAPH_ALIGNMENT_CASES, DOCX_COLOR_ALIGNMENT_FIXTURE_FLAG, DOCX_RUN_VERTICAL_FIXTURE_FLAG, DOCX_COLOR_SYSTEM_DISK_MINIMUM_BYTES, docxColorOracleCases } from "./lib/docx-color-oracle-controls.mjs";

assert.equal(process.platform, "win32");
const memoryDiagnostic = process.argv[2] === "--outline-memory-diagnostic";
const outlineSmall = process.argv[2] === "--outline-small-control";
const tableConditionControl = process.argv[2] === "--table-condition-control";
const tableStyleControl = process.argv[2] === "--table-style-control" || tableConditionControl;
const tableShadingControl = process.argv[2] === "--table-shading-control" || tableStyleControl;
const tableVertical = process.argv[2] === "--table-vertical-control" || tableShadingControl;
const styledMarkerControl = process.argv[2] === "--numbering-styled-control";
const numberingControl = process.argv[2] === "--numbering-control" || styledMarkerControl;
const runVerticalControl = process.argv[2] === "--color-alignment-vertical-control";
const runHighlightControl = process.argv[2] === "--run-highlight-control";
const paragraphShadingControl = process.argv[2] === "--paragraph-shading-control";
const runShadingControl = process.argv[2] === "--run-shading-control" || paragraphShadingControl;
const colorAlignmentControl = process.argv[2] === "--color-alignment-control" || runVerticalControl || paragraphShadingControl;
const colorControl = process.argv[2] === "--color-control" || colorAlignmentControl || runHighlightControl || runShadingControl;
const hyperlinkControl = process.argv[2] === "--hyperlink-control";
const hyperlinkFresh = process.argv[2] === "--hyperlink-direct-scaling-fresh";
const hyperlinkScaling = process.argv[2] === "--hyperlink-direct-scaling" || hyperlinkFresh;
const hyperlinkFeature = hyperlinkControl || hyperlinkScaling;
const tableSmall = process.argv[2] === "--table-small-control" || tableVertical || numberingControl || hyperlinkControl || colorControl;
const smallSemantic = tableSmall || hyperlinkScaling;
const scalingPlan = hyperlinkFresh ? Object.freeze({ ...defaultScalingPlan, paragraphs: Object.freeze([32768]), repeats: 1 }) : defaultScalingPlan;
const emphasisControl = process.argv[2] === "--emphasis-direct-scaling";
const outlineControl = process.argv[2] === "--outline-direct-scaling" || memoryDiagnostic || outlineSmall || emphasisControl;
const benchmark = process.argv[2] === "--direct-async-scaling";
const asyncDirect = benchmark || outlineControl || tableSmall || hyperlinkScaling;
const direct = process.argv[2] === "--direct-scaling" || asyncDirect;
const scaling = !outlineSmall && !tableSmall && (process.argv[2] === "--scaling" || direct);
const cancellationOnly = process.argv[2] === "--cancel-control";
const payloadControl = scaling || cancellationOnly || outlineSmall || tableSmall;
assert.ok(process.argv.length === (payloadControl ? 3 : 2));
const root = path.resolve(import.meta.dirname, ".."), execute = promisify(execFile), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const python = process.env.WITHIN_DOCX_FIXTURE_PYTHON ?? "python";
const tableFixtureHelper = path.join(root, colorControl ? "scripts/lib/docx-color-fixtures.py" : hyperlinkFeature ? "scripts/lib/docx-hyperlink-fixtures.py" : numberingControl ? "scripts/lib/docx-numbering-fixtures.py" : tableVertical ? "scripts/lib/docx-row-span-fixtures.py" : "scripts/lib/docx-table-span-fixtures.py");
const scalingFixtureHelper = path.join(root, hyperlinkScaling ? "scripts/lib/docx-hyperlink-scaling-fixtures.py" : "scripts/lib/docx-html-scaling-fixtures.py");
const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-"), sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hashFile = async file => { const hash = createHash("sha256"); for await (const b of createReadStream(file, { highWaterMark: 262144 })) hash.update(b); return hash.digest("hex"); };
const original = async () => ({ bytes: (await stat(path.join(root, "test.mkv"))).size, sha256: await hashFile(path.join(root, "test.mkv")) });
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", cases: [], sourcePins: {}, failures: [],
  scope: "Small private DOCX HTML production worker: three same-page repeats, cancellation/write-failure recovery, independent physical-output validation and sampled full-Chrome memory",
  headed: false, browserServicesDisabled: false, nativeConversionUsed: false, publicPromotion: false,
  stressAcceptance: false, nativePickerVerified: false, largeFileScalingVerified: false, speedImprovementProven: false,
  memoryFormula: "(peak complete spawned Chrome process-tree private bytes during full control window - earliest stable same clean blank Chrome private bytes) / 1048576",
  traceMode: { screenshots: true, domSnapshots: false, networkBodies: false }, requestCount: 0, forbiddenRequests: [] };
if (scaling) {
  report.scope = "Private DOCX HTML: genuine progressively larger completed documents, three same-session repeats each and unchanged whole-tree/cleanup observation; not full route qualification";
  report.scalingPlan = scalingPlan;
  report.cleanupRecoveryLimitMiB = scalingPlan.cleanupRecoveryLimitMiB;
  report.freshSessionRepeatVerified = false;
  report.fullOoxmlLayoutFidelityVerified = false;
  report.largeFileScalingVerified = false;
  report.scalingRuns = [];
}
if (cancellationOnly) report.scope = "Changed real-payload cancellation trigger plus write-error/recovery only; not a replay of completed scaling controls or full route qualification";
if (direct) {
  report.scope = "Changed direct-handle writer path: progressively larger genuine DOCX outputs/repeats/recovery; OPFS-backed test directory, NOT native picker/external drive/full route qualification";
  report.destinationAdapter = "Existing production directory=1 adapter supplies real FileSystemFileHandle from owned browser OPFS; engine/writer/bridge unchanged";
  report.destinationMode = "handle";
  report.nativeExternalDestinationVerified = false;
  report.directHandleWriterControlVerified = false;
  report.directWriterImplementation = asyncDirect ? "async-file-stream" : "shared-atomics";
  if (benchmark) report.performanceCandidate = { baseline: "evidence/2026-11-07T02-15-56-367Z-docx-html-qualification.json",
    baselineSha256: "df685c42d11a994276f03dbb2cef99570d0ae717881e7a15bc6e11cdc8ce2e47",
    minimumLargeMedianImprovement: .10, accepted: false,
    caveat: "Three repeats per size; sequential fresh sessions, not randomized interleaved A/B or universal fastest proof" };
}
if (outlineControl) report.scope = "Changed outline reader: real python-docx headings and inherited/default/direct outlines plus large documents with257referenced styles, actual async handle writer; not full Word layout, native picker or promotion";
if (outlineSmall) report.scope = "Previously unreached real python-docx heading repetitions plus actual payload cancellation/write-error/recovery only; NOT scaling, native picker, full Word rendering or public qualification";
if (emphasisControl) report.scope = "Changed supported inherited style emphasis: three native-generated semantic fixtures then unchanged full styled scaling inputs/repeats, native heading checks and payload-cancel/write-error/recovery; NOT full Word rendering/native external destination/public promotion";
if (tableSmall) report.scope = "New native DOCX horizontal span and nested table fixture with repeated async handle writes and recovery; not stress, speed, native picker, full Word layout or promotion";
if (tableVertical) report.scope = "Native two-by-two Word merge with a nested table, a flushed row-span patch, later output chunks, repeated async handle writes and recovery; not stress, speed, native picker or promotion";
if (tableShadingControl) report.scope = "Private DOCX direct table/row/cell shading, nested scope and conflict disclosure through flushed row-span patches, independent validation, repeated physical file-handle writes and recovery; not scaling, speed, native picker or promotion";
if (tableStyleControl) report.scope = "Private DOCX solid inherited table styles and conditional regions on a real saved file, including checked last-row CSS, direct shading and physical span patch, repeats and recovery; not scaling, speed, native picker or promotion";
if (tableConditionControl) report.scope = "Private DOCX explicit row/cell conditional fills from packed and named masks on a real saved file; not scaling, speed, native picker or promotion";
if (numberingControl) report.scope = "Native Word numbered/bullet/inherited/restarted lists and nested tables through actual async selected-handle production writes; three repeats and adverse recovery, not full Word/scaling/native-picker/public qualification";
if (styledMarkerControl) report.scope += "; independent exact marker emphasis, theme/direct color and paragraph isolation";
if (colorControl) report.scope = "Native Word RGB, automatic, inherited and theme text color through actual async selected-handle production writes; three repeats and adverse recovery, not full Word/scaling/native-picker/public qualification";
if (colorAlignmentControl) report.scope = "Combined native DOCX colors, inherited/direct paragraph alignment and RTL layout edges with independently validated headings, repeated async selected-handle writes and adverse recovery; not scaling, native picker, full Word layout or public qualification";
if (runVerticalControl) report.scope = "Combined native DOCX color, paragraph alignment, and baseline/superscript/subscript checked on every formatted segment, with repeats and adverse recovery; not scaling, native picker, full Word layout or public qualification";
if (runHighlightControl) report.scope = "Private DOCX HTML fixed-palette run highlighting, inheritance and explicit clears, with independently validated output, repeats and adverse recovery; not scaling, native picker, full Word layout or public qualification";
if (runShadingControl) report.scope = "Private DOCX HTML inherited and direct solid run shading, theme mapping, highlight precedence and explicit clears; independently validated repeats and adverse recovery, not scaling, native picker, full Word layout or public qualification";
if (paragraphShadingControl) report.scope = "Private DOCX HTML solid paragraph and heading backgrounds alongside independent run shading, semantic alignment and clear overrides; exact validated output, repeats and adverse recovery, not scaling, native picker or public qualification";
if (hyperlinkControl) report.scope = "Native Word explicit links, unsafe-target inactivation, forward/backward bookmarks, styled text and nested tables through actual async selected-handle production writes; three repeats and adverse recovery, not full Word/scaling/native-picker/public qualification";
if (hyperlinkScaling) { report.scope = "Current production DOCX hyperlinks: genuine stored-ZIP content scaling with fixed1024relationships/64bookmarks and every paragraph/link independently validated; same original whole-tree/cleanup limits, no service changes or public acceptance";
  report.hyperlinkScaling = { freshLargestOnly: hyperlinkFresh, firstSessionPlannedRepeats: 3, freshSessionPlannedRepeats: 1, crossSessionComparisonVerified: false }; }
const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const p = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const packageBytes = (body, level = 6, invalidPackage = false) => zipSync({
  "[Content_Types].xml": strToU8('<Types xmlns="' + (invalidPackage ? "" : "http://schemas.openxmlformats.org/package/2006/content-types") + '">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  "_rels/.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  "word/document.xml": strToU8(`<w:document xmlns:w="${word}"><w:body>${body}</w:body></w:document>`),
}, { level });
const sourceValidator = String.raw`
import sys,json,zipfile,xml.etree.ElementTree as ET,xml.parsers.expat
types='http://schemas.openxmlformats.org/package/2006/content-types'
rels='http://schemas.openxmlformats.org/package/2006/relationships'
word='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 def metadata(name):
  with z.open(name) as f:b=f.read(4097)
  assert len(b)<=4096
  return ET.fromstring(b)
 ct=metadata('[Content_Types].xml');assert ct.tag=='{'+types+'}Types'
 assert any(x.tag=='{'+types+'}Override' and x.get('PartName')=='/word/document.xml' and x.get('ContentType')=='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' for x in ct)
 assert any(x.tag=='{'+types+'}Default' and x.get('Extension')=='rels' and x.get('ContentType')=='application/vnd.openxmlformats-package.relationships+xml' for x in ct)
 relationships=metadata('_rels/.rels');assert relationships.tag=='{'+rels+'}Relationships'
 assert any(x.tag=='{'+rels+'}Relationship' and x.get('Id') and x.get('Type')=='http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument' and x.get('Target')=='word/document.xml' and x.get('TargetMode')!='External' for x in relationships)
 parser=xml.parsers.expat.ParserCreate(namespace_separator='}');state={'depth':0,'root':False,'body':0,'paragraphs':0}
 def start(name,attrs):
  if state['depth']==0:assert name==word+'}document';state['root']=True
  if name==word+'}body':assert state['depth']==1;state['body']+=1
  if name==word+'}p':state['paragraphs']+=1
  state['depth']+=1;assert state['depth']<=256
 def end(name):state['depth']-=1
 def forbidden(*args):raise ValueError('DTD forbidden')
 parser.StartElementHandler=start;parser.EndElementHandler=end;parser.StartDoctypeDeclHandler=forbidden
 with z.open('word/document.xml') as f:
  while True:
   b=f.read(65536)
   if not b:break
   parser.Parse(b,False)
 parser.Parse(b'',True)
 assert state['root'] and state['body']==1 and state['depth']==0
 print(json.dumps({'zipCrcVerified':True,'packageNamespacesAndMainRelationshipVerified':True,'wordXmlWellFormed':True,'paragraphs':state['paragraphs'],'sourceValidator':'independent Python zipfile, bounded package metadata ElementTree and streaming Expat; not complete OOXML XSD/layout validation'}))
`;
const validator = String.raw`
import sys,json,hashlib
from html.parser import HTMLParser
class Document(HTMLParser):
 def __init__(self): super().__init__(convert_charrefs=True); self.tags={}; self.paragraphs=[]; self.current=None; self.csp=False
 def handle_starttag(self,tag,attrs):
  assert tag in ['html','head','meta','title','style','body','p','strong','em','u','s','table','tr','td','br'],tag
  self.tags[tag]=self.tags.get(tag,0)+1
  if tag=='p': assert self.current is None; self.current=[]
  if tag=='meta' and dict(attrs).get('http-equiv','').lower()=='content-security-policy': self.csp="default-src 'none'" in dict(attrs).get('content','')
 def handle_endtag(self,tag):
  if tag=='p': assert self.current is not None; self.paragraphs.append(''.join(self.current)); self.current=None
 def handle_data(self,data):
  if self.current is not None:self.current.append(data)
h=hashlib.sha256(); parser=Document()
with open(sys.argv[1],'rb') as f:
 import codecs
 decoder=codecs.getincrementaldecoder('utf-8')('strict')
 while True:
  b=f.read(65536)
  if not b:break
  h.update(b);parser.feed(decoder.decode(b))
 parser.feed(decoder.decode(b'',True));parser.close()
assert parser.paragraphs==['Hello '+chr(0x03b2)+' & <script>not-executable</script> '+chr(0x1f600),'Cell one','Cell two','Inserted'],parser.paragraphs
assert parser.tags['strong']==1 and parser.tags['em']==1 and parser.tags['table']==1 and parser.tags['tr']==1 and parser.tags['td']==2
assert parser.csp and parser.current is None
print(json.dumps({'sha256':h.hexdigest(),'paragraphs':len(parser.paragraphs),'tableCells':parser.tags['td'],'strong':parser.tags['strong'],'italic':parser.tags['em'],'csp':parser.csp,'validator':'independent Python streaming HTMLParser, exact Unicode paragraph content and semantic tag counts'}))
`;
const semanticFixtureArgs = (...args) => [tableFixtureHelper, ...args,
  ...(colorAlignmentControl ? [DOCX_COLOR_ALIGNMENT_FIXTURE_FLAG] : []), ...(runVerticalControl ? [DOCX_RUN_VERTICAL_FIXTURE_FLAG] : []),
  ...(runHighlightControl ? ["--run-highlight"] : []),
  ...(runShadingControl ? ["--run-shading"] : []),
  ...(paragraphShadingControl ? ["--paragraph-shading"] : []),
  ...(tableConditionControl ? ["--table-conditions"] : tableStyleControl ? ["--table-style"] : tableShadingControl ? ["--table-shading"] : []),
  ...(styledMarkerControl ? ["--styled-markers"] : [])];
const validateArgs = file => smallSemantic ? semanticFixtureArgs("validate", file) : ["-c", validator, file];
async function verifySavedTableCss(file, context, { styleFragmentStartByte: start, styleFragmentEndByte: end }) {
  // Read only the two bounded windows containing the actual CSS and tiny
  // styled table. Do not read or construct a document from the full output.
  const windowBytes = 4096, handle = await open(file, "r");
  let fragment;
  try {
    const { size } = await handle.stat();
    assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= windowBytes &&
      end > start && end - start <= windowBytes && end <= size);
    const first = Buffer.alloc(windowBytes), tableBytes = Buffer.alloc(end - start);
    assert.equal((await handle.read(first, 0, windowBytes, 0)).bytesRead, windowBytes);
    assert.equal((await handle.read(tableBytes, 0, tableBytes.length, start)).bytesRead, tableBytes.length);
    const prefix = first.toString("utf8"), table = tableBytes.toString("utf8");
    const head = prefix.indexOf("</head>");
    assert.ok(head > 0 && table.startsWith("<p>Style table checks</p>") && table.endsWith("</table>"));
    fragment = prefix.slice(0, head + 7) + "<body>" + table + "</body></html>";
  } finally { await handle.close(); }
  const preview = await context.newPage();
  try {
    await preview.setContent(fragment, { timeout: 10000, waitUntil: "domcontentloaded" });
    const colors = await preview.locator("td").evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor));
    assert.deepEqual(colors, ["rgb(1, 2, 3)", "rgb(52, 86, 120)", tableConditionControl ? "rgb(34, 68, 102)" : "rgb(52, 86, 120)",
      "rgb(17, 34, 51)", tableConditionControl ? "rgb(153, 170, 187)" : "rgb(102, 119, 136)", "rgb(170, 187, 204)",
      "rgb(17, 34, 51)", "rgba(0, 0, 0, 0)", "rgb(170, 187, 204)",
      "rgb(68, 85, 102)", "rgb(68, 85, 102)", "rgb(85, 102, 119)"]);
    return { colors, windowBytes, start, end, physicallyReadBytes: windowBytes + end - start, fullOutputBuffered: false };
  } finally { await preview.close(); }
}
let runtime, server, chrome, chromeBirth, browser, page, context, monitor, timer, pending = null, observerError = null, traceStarted = false;
let realmSampler, realmPending = null, rejectSafetyStop;
let cleanupDiagnostic;
const realmObservations = [], safetyStop = new Promise((_, reject) => { rejectSafetyStop = reject; });
// This single bounded signal is observed from creation, including between jobs.
void safetyStop.catch(() => {});
const samples = []; let controlStart = null, controlEnd = null;
const drain = () => pending ??= (async () => { if (!monitor) return; const batch = await monitor.drain();
  assert.equal(batch.overflow, false); assert.ok(samples.length + batch.samples.length <= (scaling ? scalingPlan.sampleCap : 1200), "Finite control sample cap"); samples.push(...batch.samples);
  if ((scaling || tableSmall) && controlStart !== null && report.blankBaseline) {
    const valid = batch.samples.filter(row => Date.parse(row.timestamp) >= controlStart && row.privateBytes !== null);
    assert.ok(valid.every(row => (row.privateBytes - report.blankBaseline.privateBytes) / 1048576 <= 250), "Unchanged full-process-tree250MiB safety stop");
  }
})().finally(() => { pending = null; });
const sampleRealms = () => realmPending ??= (async () => {
  if (!realmSampler) return;
  assert.ok(realmObservations.length < 600);
  realmObservations.push({ timestamp: new Date().toISOString(), ...await realmSampler.sample() });
})().finally(() => { realmPending = null; });
const stable = async () => {
  const rows = [], deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    await drain(); const last = samples.at(-1);
    if (last && rows.at(-1)?.sequence !== last.sequence) rows.push({ ...last, elapsedMs: Date.parse(last.timestamp) });
    const value = stableWindow(rows); if (value) return value;
    await pause(1000);
  }
  throw new Error("Unchanged30s/five-sample/8s/2% stable baseline unavailable");
};
if (colorControl) {
  const systemDrive = process.env.SystemDrive;
  assert.match(systemDrive ?? "", /^[A-Z]:$/i, "Windows system drive unavailable; no browser launched");
  const systemDisk = await statfs(systemDrive + path.sep), freeBytes = systemDisk.bavail * systemDisk.bsize;
  assert.ok(freeBytes >= DOCX_COLOR_SYSTEM_DISK_MINIMUM_BYTES,
    `System drive has ${freeBytes} free bytes; need ${DOCX_COLOR_SYSTEM_DISK_MINIMUM_BYTES} of host headroom before launching a browser`);
  report.systemDiskPreflight = { freeBytes, minimumBytes: DOCX_COLOR_SYSTEM_DISK_MINIMUM_BYTES };
}
try {
  report.hostMemory = await inspectStressHostMemory(); assert.equal(report.hostMemory.safeToStart, true);
  const disk = await statfs(root); report.diskFreeBytes = disk.bavail * disk.bsize;
  assert.ok(report.diskFreeBytes >= (scaling ? scalingPlan.requiredDiskBytes : 512 * 1024 ** 2));
  report.python = (await execute(python, ["--version"], { windowsHide: true, timeout: 10000 })).stdout.trim();
  report.protectedOriginalBefore = await original(); assert.deepEqual(report.protectedOriginalBefore,
    { bytes: 2958573265, sha256: "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34" });
  report.browserBefore = await inspectInstalledChromePin();
  report.executedHead = (await execute(process.env.WITHIN_GIT_EXECUTABLE ?? "git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, timeout: 10000 })).stdout.trim();
  for (const file of ["scripts/qualify-docx-html.mjs", "workers/docx-html-conversion.ts", "workers/docx-conversion.ts",
    "workers/conversion.worker.ts", "lib/capability-registry.ts", "package-lock.json", "scripts/lib/birth-aware-chromium-memory.mjs",
    "scripts/lib/birth-type-capture.mjs", "scripts/lib/select-owned-local-browser-file.mjs",
    "scripts/lib/docx-html-scaling-control.mjs", "scripts/lib/docx-html-scaling-fixtures.py", "scripts/lib/opfs-output-validation-backing.mjs", "scripts/lib/cdp-realm-memory.mjs", "scripts/lib/browser-payload-cancellation.mjs",
    "scripts/lib/docx-direct-control.mjs", "app/converter/ConverterApp.tsx", "workers/random-access-destination.ts", "workers/direct-file-writer.worker.ts", "workers/direct-writer-protocol.ts",
    "workers/docx-outline.ts", "workers/docx-numbering.ts", "workers/docx-hyperlinks.ts", "scripts/lib/docx-outline-fixtures.py", "scripts/lib/docx-emphasis-fixtures.py", "scripts/lib/bounded-error-details.mjs",
    "scripts/lib/docx-cleanup-diagnostic.mjs", "scripts/lib/bounded-dom-counters.mjs", "scripts/lib/live-memory-infra.mjs", "scripts/lib/memory-infra-attribution.mjs", "scripts/lib/owned-chromium-cleanup.mjs"])
    report.sourcePins[file] = await hashFile(path.join(root, file));
  for (const file of ["workers/docx-colors.ts", "workers/docx-table-style.ts", "scripts/lib/docx-color-oracle-controls.mjs"])
    report.sourcePins[file] = await hashFile(path.join(root, file));
  if (tableStyleControl) {
    report.sourcePins["scripts/lib/graceful-owned-chromium-cleanup.mjs"] = await hashFile(path.join(root, "scripts/lib/graceful-owned-chromium-cleanup.mjs"));
    const reference = "evidence/2026-12-11T23-25-59-387Z-xml-token-batches-scale.json";
    const sha256 = await hashFile(path.join(root, reference));
    assert.equal(sha256, "cef20cc1e5a6521bbd77fd6086d212c2fd58a0d085295c0d9b192e89cebb2c65");
    const xml = JSON.parse(await readFile(path.join(root, reference), "utf8"));
    assert.ok(xml.headless && !xml.browserServicesDisabled && xml.blank.stable);
    const assets = path.join(root, "dist/client/assets");
    const workers = (await readdir(assets)).filter(file => /^conversion\.worker-[a-zA-Z0-9_-]+\.js$/u.test(file));
    assert.equal(workers.length, 1);
    report.productionWorker = { file: workers[0], sha256: await hashFile(path.join(assets, workers[0])) };
    report.startupReference = { file: reference, sha256, sameChromeVersion: xml.chromeVersion === report.browserBefore.version,
      sameProductionWorker: xml.workerSha256 === report.productionWorker.sha256, baselineReused: false };
  }
  if (smallSemantic) {
    report.sourcePins[path.relative(root, tableFixtureHelper).replaceAll("\\", "/")] = await hashFile(tableFixtureHelper);
    report.sourcePins["scripts/lib/reconcile-chromium-births.mjs"] = await hashFile(path.join(root, "scripts/lib/reconcile-chromium-births.mjs"));
  }
  if (hyperlinkScaling) report.sourcePins["scripts/lib/docx-hyperlink-scaling-fixtures.py"] = await hashFile(scalingFixtureHelper);
  runtime = await createOwnedRuntimeScratch("docx-html-qualification-");
  const env = { ...runtime.env, PYTHONDONTWRITEBYTECODE: "1", WRANGLER_SEND_METRICS: "false" };
  report.validatorControls = [];
  const referenceHtml = smallSemantic
    ? (await execute(python, semanticFixtureArgs("reference"), { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: tableVertical || numberingControl || hyperlinkFeature || colorControl ? 1048576 : 32768 })).stdout
    : '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"></head><body>' +
    '<p><strong><em>Hello β &amp; &lt;script&gt;not-executable&lt;/script&gt; 😀</em></strong></p>' +
    '<table><tr><td><p>Cell one</p></td><td><p>Cell two</p></td></tr></table><p>Inserted</p></body></html>';
  const validatorCases = colorControl ? docxColorOracleCases(referenceHtml, { checkAlignment: colorAlignmentControl, checkVertical: runVerticalControl,
    checkParagraphShading: paragraphShadingControl }) : [["positive", referenceHtml, true], ["wrong-text", referenceHtml.replace("Cell two", "wrong"), false],
    ["active-markup", referenceHtml.replace("</body>", "<script>alert(1)</script></body>"), false]];
  if (runHighlightControl) {
    for (const [label, from, to] of [["lost-default-highlight", ";background-color:#ffff00", ""],
      ["wrong-highlight-palette-color", "background-color:#008080", "background-color:#808080"],
      ["highlight-spilled-into-cleared-run", 'style="color:CanvasText">Automatic', 'style="color:CanvasText;background-color:#ffff00">Automatic'],
      ["unsafe-highlight-css", "background-color:#00ff00", "background-image:url(https://bad.invalid)"]]) {
      const changed = referenceHtml.replace(from, to);
      assert.notEqual(changed, referenceHtml);
      validatorCases.push([label, changed, false]);
    }
  }
  if (runShadingControl) {
    for (const [label, from, to] of [
      ["lost-default-shading", ";background-color:#fedcba", ""],
      ["pattern-foreground-replaced-by-fill", "background-color:#bbaacc", "background-color:#401020"],
      ["highlight-incorrectly-covered-by-shading", "background-color:#ff0000", "background-color:#95b3d7"],
      ["clear-highlight-suppressed-shading", 'style="color:CanvasText;background-color:#95b3d7">Automatic', 'style="color:CanvasText">Automatic'],
      ["pattern-incorrectly-flattened", 'style="color:#101820">Saved system RGB', 'style="color:#101820;background-color:#ff8822">Saved system RGB'],
      ["nil-shading-leaked", 'style="color:#112233">After the payload', 'style="color:#112233;background-color:#fedcba">After the payload'],
      ["arbitrary-shading-css", "background-color:#aaee55", "background-image:url(https://bad.invalid)"],
    ]) {
      const changed = referenceHtml.replace(from, to);
      assert.notEqual(changed, referenceHtml, label);
      validatorCases.push([label, changed, false]);
    }
  }
  if (smallSemantic && !colorControl) validatorCases.push(["missing-column-span", referenceHtml.replace(' colspan="2"', ""), false],
    ["lost-nested-table", referenceHtml.replace("<table><tr><td colspan=", "<tr><td colspan="), false]);
  if (tableVertical) validatorCases.push(["unpatched-row-span", referenceHtml.replace('rowspan="00002"', 'rowspan="00001"'), false],
    ["lost-post-patch-tail", referenceHtml.replace("After patch", "Damaged"), false]);
  if (tableShadingControl) for (const [label, from, to] of [
    ["lost-cell-overrides-fallback", "background-color:#bada55", "background-color:#ccddee"],
    ["nested-table-uses-outer-color", "background-color:#102030", "background-color:#bada55"],
    ["row-theme-lost-to-saved-rgb", "background-color:#4f81bd", "background-color:#010203"],
    ["explicit-clear-leaks-table-color", "<td><p>A", '<td style="background-color:#ccddee"><p>A'],
    ["pattern-is-incorrectly-flattened", "<td><p>B", '<td style="background-color:#112233"><p>B'],
    ["solid-fill-uses-wrong-plane", "background-color:#778899", "background-color:#abcdef"],
    ["unsafe-shading-css", "background-color:#bada55", "background-image:url(https://bad.invalid)"],
  ]) {
    const changed = referenceHtml.replace(from, to);
    assert.notEqual(changed, referenceHtml, label);
    validatorCases.push([label, changed, false]);
  }
  if (tableStyleControl) for (const [label, from, to] of [
    ["ignored-child-style", tableConditionControl ? 'background-color:#345678"><p>Style01' : "--within-docx-row:#345678",
      tableConditionControl ? 'background-color:#334455"><p>Style01' : "--within-docx-row:#334455"],
    ["wrong-row-band", "--within-docx-row:#99aabb", "--within-docx-row:#667788"],
    ["lost-last-corner", "--within-docx-last-row:#556677", "--within-docx-last-row:#445566"],
    ["broken-last-row-rule", "tr:last-child>", "tr:first-child>"],
  ]) {
    const changed = referenceHtml.replace(from, to);
    assert.notEqual(changed, referenceHtml, label);
    validatorCases.push([label, changed, false]);
  }
  if (tableConditionControl) for (const [label, from, to] of [
    ["ignored-named-over-packed-corner", 'background-color:#224466"><p>Style02', 'background-color:#345678"><p>Style02'],
    ["ignored-explicit-row-band", 'background-color:#99aabb"><p>Style11', 'background-color:#667788"><p>Style11'],
  ]) {
    const changed = referenceHtml.replace(from, to);
    assert.notEqual(changed, referenceHtml, label);
    validatorCases.push([label, changed, false]);
  }
  if (tableStyleControl) {
    const start = referenceHtml.indexOf("<p>Style table checks</p>"), end = referenceHtml.indexOf("</table>", start) + 8;
    assert.ok(start >= 0 && end > start);
    const relocated = (referenceHtml.slice(0, start) + referenceHtml.slice(end))
      .replace("</body>", referenceHtml.slice(start, end) + "</body>");
    assert.notEqual(relocated, referenceHtml);
    validatorCases.push(["style-table-after-tail", relocated, false]);
  }
  if (numberingControl) validatorCases.push(["wrong-list-label", referenceHtml.replace("A.i)", "A.ii)"), false],
    ["wrong-list-level", referenceHtml.replace('data-docx-list-level="1"', 'data-docx-list-level="2"'), false],
    ["wrong-restart-value", referenceHtml.replace('value="7"', 'value="8"'), false]);
  if (styledMarkerControl) validatorCases.push(["wrong-marker-theme", referenceHtml.replace("#1367a2", "#990000"), false],
    ["lost-marker-strike", referenceHtml.replace("underline line-through", "underline"), false],
    ["marker-style-spilled-into-paragraph", referenceHtml.replace('<p><span class="docx-list-marker"', '<p style="font-weight:bold"><span class="docx-list-marker"'), false]);
  if (hyperlinkFeature) validatorCases.push(["wrong-link-target", referenceHtml.replace("example.invalid/path", "other.invalid/path"), false],
    ["lost-bookmark", referenceHtml.replace('id="docx-bookmark-', 'data-dropped="docx-bookmark-'), false],
    ["lost-link-emphasis", referenceHtml.replace("<strong>", "").replace("</strong>", ""), false],
    ["lost-referrer-protection", referenceHtml.replace("noreferrer noopener", "noopener"), false],
    ["activated-unsafe-link", referenceHtml.replace('<span data-docx-link-disabled="unsafe-target">', '<a href="javascript:alert(1)">'), false]);
  for (const [name, html, accepted] of validatorCases) {
    const file = path.join(runtime.directory, `validator-${name}.html`); await writeFile(file, html, { flag: "wx" });
    let exitCode = 0;
    try { await execute(python, validateArgs(file), { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 }); }
    catch (error) { assert.equal(typeof error.code, "number"); exitCode = error.code; }
    assert.equal(exitCode === 0, accepted, "Independent validator preflight: " + name);
    report.validatorControls.push({ name, expectedAccepted: accepted, exitCode });
  }
  const ownedPrefix = direct ? "within-test-direct-docx-html-" : "";
  const input = path.join(runtime.directory, ownedPrefix + "structure.docx"), cancellation = path.join(runtime.directory, ownedPrefix + "cancel.docx");
  const body = '<w:p><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>Hello β &amp; &lt;script&gt;not-executable&lt;/script&gt; 😀</w:t></w:r></w:p>' +
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid><w:tr><w:tc>${p("Cell one")}</w:tc><w:tc>${p("Cell two")}</w:tc></w:tr></w:tbl>` +
    '<w:p><w:del w:id="1" w:author="fixture"><w:r><w:delText>Deleted</w:delText></w:r></w:del><w:ins w:id="2" w:author="fixture"><w:r><w:t>Inserted</w:t></w:r></w:ins></w:p>';
  if (smallSemantic) report.tableFixture = JSON.parse((await execute(python, semanticFixtureArgs("generate", input),
    { cwd: root, env, windowsHide: true, timeout: 30000, maxBuffer: 32768 })).stdout);
  else await writeFile(input, packageBytes(body), { flag: "wx" });
  if (colorAlignmentControl) assert.equal(report.tableFixture.expectedAlignedParagraphs, DOCX_PARAGRAPH_ALIGNMENT_CASES);
  if (runVerticalControl) assert.equal(report.tableFixture.expectedVerticalSegments, DOCX_COLOR_CASES);
  if (runHighlightControl) assert.equal(report.tableFixture.expectedHighlightSegments, DOCX_COLOR_CASES);
  if (runShadingControl) assert.equal(report.tableFixture.expectedShadingSegments, DOCX_COLOR_CASES);
  if (paragraphShadingControl) assert.equal(report.tableFixture.expectedParagraphShadingCases, DOCX_PARAGRAPH_ALIGNMENT_CASES);
  // Finite generated cancellation fixture BEFORE browser conversion, never a user-file copy.
  if (hyperlinkScaling) report.hyperlinkCancellationFixture = JSON.parse((await execute(python, [scalingFixtureHelper, "generate", cancellation, "2048"],
    { cwd: root, env, windowsHide: true, timeout: 30000, maxBuffer: 32768 })).stdout);
  else {
    const text = "cancel payload ".repeat(600000);
    const cancelBody = colorControl ? '<w:p><w:r><w:rPr><w:color w:val="124578"/>' +
      (runShadingControl ? '<w:shd w:val="clear" w:fill="aaee55"/>' : "") + '</w:rPr><w:t>' + text + '</w:t></w:r></w:p>' : p(text);
    await writeFile(cancellation, packageBytes(cancelBody, 0), { flag: "wx" });
  }
  report.sourceValidation = [];
  for (const [kind, file] of [["structure", input], ["cancellation", cancellation]]) {
    const proof = JSON.parse((await execute(python, ["-c", sourceValidator, file], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
    report.sourceValidation.push({ kind, ...proof });
  }
  const invalidPackage = path.join(runtime.directory, "invalid-package.docx"); await writeFile(invalidPackage, packageBytes(p("invalid package"), 6, true), { flag: "wx" });
  await assert.rejects(execute(python, ["-c", sourceValidator, invalidPackage], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 }), error => error.code === 1);
  report.invalidPackageControlRejected = true;
  report.fixture = { bytes: (await stat(input)).size, sha256: await hashFile(input), cancelBytes: (await stat(cancellation)).size };
  const scalingInputs = [];
  if (scaling) {
    const helper = scalingFixtureHelper;
    for (const paragraphs of scalingPlan.paragraphs) {
      const file = path.join(runtime.directory, direct ? `${ownedPrefix}${paragraphs}.docx` : `scaling-${paragraphs}.docx`);
      const generated = JSON.parse((await execute(python, [helper, outlineControl ? "generate-styled" : "generate", file, String(paragraphs)],
        { cwd: root, env, windowsHide: true, timeout: 120000, maxBuffer: 32768 })).stdout);
      const validated = JSON.parse((await execute(python, ["-c", sourceValidator, file],
        { cwd: root, env, windowsHide: true, timeout: 120000, maxBuffer: 32768 })).stdout);
      assert.equal(validated.paragraphs, paragraphs);
      const bytes = (await stat(file)).size;
      if (paragraphs === scalingPlan.paragraphs.at(-1)) assert.ok(bytes > 100 * 1024 ** 2);
      scalingInputs.push({ file, paragraphs, bytes, sha256: await hashFile(file), generated, validated });
    }
    report.scalingInputs = scalingInputs.map(({ file, ...proof }) => { void file; return proof; });
    if (memoryDiagnostic) {
      const file = "evidence/2026-11-07T02-51-38-596Z-docx-html-qualification.json", bytes = await readFile(path.join(root, file));
      assert.equal(sha(bytes), "ecea1214979260e55527d2592daf71033ea1a9dd140543dc8e4cd17c8dced3ac");
      const failed = JSON.parse(bytes);
      for (const key of ["workers/docx-html-conversion.ts", "workers/docx-conversion.ts", "workers/docx-outline.ts", "workers/conversion.worker.ts",
        "workers/random-access-destination.ts", "workers/direct-file-writer.worker.ts", "workers/direct-writer-protocol.ts", "app/converter/ConverterApp.tsx", "lib/capability-registry.ts", "package-lock.json"])
        assert.equal(report.sourcePins[key], failed.sourcePins[key], "Diagnostic must retain failed production source: " + key);
      for (const fixture of scalingInputs) {
        const prior = failed.scalingInputs.find(row => row.paragraphs === fixture.paragraphs);
        assert.equal(fixture.bytes, prior.bytes); assert.equal(fixture.sha256, prior.sha256);
      }
      report.diagnosticComparison = { file, sha256: sha(bytes), identicalProductionSourcesAndInputs: true,
        identicalSettings: true, browserServiceExclusions: false, qualification: false };
    }
    // Test the separate streaming large-output validator BEFORE conversion.
    const fixture = path.join(runtime.directory, "validator-scaling.html");
    const text = number => String(number).padStart(8, "0") + "|" + "bounded-stream-".repeat(280) + "|β 😀 &amp; &lt;script&gt;safe&lt;/script&gt;";
    const positive = hyperlinkScaling ? (await execute(python, [helper,"reference"], {cwd:root,env,windowsHide:true,timeout:10000,maxBuffer:32768})).stdout
      : `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><p>${text(0)}</p><p>${text(1)}</p></body></html>`;
    report.scalingValidatorControls = [];
    const scalingValidatorCases = [["positive", positive, true], ["wrong-ordinal", positive.replace("00000001|", "00000007|"), false],
      ["active-markup", positive.replace("</body>", "<script>bad</script></body>"), false], ["truncated", positive.slice(0, -25), false]];
    if (hyperlinkScaling) scalingValidatorCases.push(["wrong-external-target",positive.replace("item/1?", "item/7?"),false],
      ["wrong-local-target",positive.replace('href="#docx-bookmark-4230303031"','href="#docx-bookmark-4230303037"'),false],
      ["lost-link-emphasis",positive.replace("<strong>","").replace("</strong>",""),false],
      ["lost-bookmark",positive.replace('id="docx-bookmark-', 'data-dropped="docx-bookmark-'),false]);
    for (const [name, value, accepted] of scalingValidatorCases) {
      await writeFile(fixture, value); let exitCode = 0;
      try { await execute(python, [helper, "validate", fixture, "2"], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 }); }
      catch (error) { assert.equal(typeof error.code, "number"); exitCode = error.code; }
      assert.equal(exitCode === 0, accepted); report.scalingValidatorControls.push({ name, exitCode, expectedAccepted: accepted });
    }
  }
  let outlineFixture;
  if (outlineControl) {
    const helper = path.join(root, "scripts/lib/docx-outline-fixtures.py");
    outlineFixture = path.join(runtime.directory, ownedPrefix + "outline.docx");
    const generated = JSON.parse((await execute(python, [helper, "generate", outlineFixture], { cwd: root, env, windowsHide: true, timeout: 30000, maxBuffer: 32768 })).stdout);
    const sourceValidation = JSON.parse((await execute(python, ["-c", sourceValidator, outlineFixture], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
    report.outlineControl = { fixtureBytes: (await stat(outlineFixture)).size, fixtureSha256: await hashFile(outlineFixture), generated, sourceValidation,
      validatorControls: [], cases: [], fullWordRenderingVerified: false };
    const reference = '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"></head><body>' +
      '<h1><strong>Outline α 😀</strong></h1><h2>Inherited heading</h2><p>Body override</p><h3><strong>Third level</strong></h3><p role="heading" aria-level="9">Deep outline</p>' +
      '<p><strong><em>Direct emphasis</em></strong></p><table><tr><td><p>Cell one</p></td><td><p>Cell two</p></td></tr></table></body></html>';
    const file = path.join(runtime.directory, "outline-validator.html");
    for (const [name, html, accepted] of [["positive", reference, true], ["wrong-heading", reference.replaceAll("h2>", "p>"), false],
      ["wrong-text", reference.replace("Cell two", "bad"), false], ["active-markup", reference.replace("</body>", "<script>bad</script></body>"), false],
      ["unclosed", reference.replace("</html>", ""), false]]) {
      await writeFile(file, html); let exitCode = 0;
      try { await execute(python, [helper, "validate", file], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 }); }
      catch (error) { assert.equal(typeof error.code, "number"); exitCode = error.code; }
      assert.equal(exitCode === 0, accepted); report.outlineControl.validatorControls.push({ name, exitCode, expectedAccepted: accepted });
    }
  }
  let emphasisFixture;
  if (emphasisControl) {
    const helper = path.join(root, "scripts/lib/docx-emphasis-fixtures.py");
    emphasisFixture = path.join(runtime.directory, ownedPrefix + "emphasis.docx");
    const generated = JSON.parse((await execute(python, [helper, "generate", emphasisFixture], { cwd: root, env, windowsHide: true, timeout: 30000, maxBuffer: 32768 })).stdout);
    const validated = JSON.parse((await execute(python, ["-c", sourceValidator, emphasisFixture], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
    report.emphasisControl = { generated, sourceValidation: validated, fixtureBytes: (await stat(emphasisFixture)).size,
      fixtureSha256: await hashFile(emphasisFixture), validatorControls: [], cases: [], fullWordRenderingVerified: false };
    const reference = (await execute(python, [helper, "reference"], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout;
    const file = path.join(runtime.directory, "emphasis-validator.html");
    for (const [name, value, accepted] of [["positive", reference, true], ["wrong-toggle", reference.replace("<strong>Direct override</strong>", "Direct override"), false],
      ["wrong-text", reference.replace("Mixed second", "bad"), false], ["active-markup", reference.replace("</body>", "<script>bad</script></body>"), false],
      ["unclosed", reference.replace("</html>", ""), false]]) {
      await writeFile(file, value); let exitCode = 0;
      try { await execute(python, [helper, "validate", file], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 }); }
      catch (error) { assert.equal(typeof error.code, "number"); exitCode = error.code; }
      assert.equal(exitCode === 0, accepted); report.emphasisControl.validatorControls.push({ name, expectedAccepted: accepted, exitCode });
    }
  }
  const port = await new Promise((resolve, reject) => { const socket = createServer(); socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => { const p = socket.address().port; socket.close(error => error ? reject(error) : resolve(p)); }); });
  server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env, port });
  report.serverLaunchIdentity = server.identity;
  const profile = path.join(runtime.directory, "profile");
  report.launchArguments = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
  chrome = spawn(report.browserBefore.launcher.path, report.launchArguments, { cwd: root, env, windowsHide: true, stdio: "ignore" });
  chromeBirth = await queryReliableProcessIdentity(chrome.pid); assert.ok(chromeBirth);
  report.browserLaunchIdentity = chromeBirth;
  monitor = await startClassifiedChromiumMemoryMonitor(chrome.pid, runtime.directory, 100);
  let activePort; const debuggerDeadline = Date.now() + 15000;
  while (Date.now() < debuggerDeadline) {
    try { activePort = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0]; if (/^\d+$/.test(activePort)) break; }
    catch (error) { if (error.code !== "ENOENT") throw error; } await pause(200);
  }
  assert.match(activePort ?? "", /^\d+$/); browser = await chromium.connectOverCDP(`http://127.0.0.1:${activePort}`);
  context = browser.contexts()[0]; page = context.pages()[0];
  if (tableStyleControl) {
    // Match the successful normal-service XML startup: qualify the original
    // clean page instead of initiating a redundant navigation before sampling.
    assert.equal(page.url(), "about:blank");
    report.originalBlankNavigationUnchanged = true;
  } else await page.goto("about:blank");
  report.blankBaseline = await stable();
  if (scaling) {
    const debuggerVersion = await (await fetch(`http://127.0.0.1:${activePort}/json/version`)).json();
    realmSampler = await connectRealmSampler(debuggerVersion.webSocketDebuggerUrl, server.baseURL);
  }
  await context.addInitScript(`window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(${encodeBoundedValidationChunk.toString()});`);
  if (payloadControl) await context.addInitScript(`window.__WITHIN_PAYLOAD_CANCEL__=(${cancelAfterRealBrowserPayload.toString()});`);
  if (direct) {
    await context.addInitScript(`window.__WITHIN_NEW_DOCX_COMPLETION__=(${completeNewBrowserJob.toString()});`);
    await context.addInitScript(`(${installDocxDestinationObservation.toString()})();`);
  }
  await context.route("**/*", async route => {
    const request = route.request(); report.requestCount++;
    let frameUrl = null; try { frameUrl = request.frame()?.url() ?? null; } catch { /* worker-owned request */ }
    const classification = classifyPrivateRequest({ method: request.method(), url: request.url(),
      postData: ["GET", "HEAD"].includes(request.method()) ? request.postData() : "forbidden-non-read-method",
      frameUrl, serviceWorkerUrl: request.serviceWorker?.()?.url() ?? null }, server.baseURL);
    if (classification === "forbidden") {
      assert.ok(report.forbiddenRequests.length < 16); report.forbiddenRequests.push({ method: request.method(), url: request.url().slice(0, 2048) }); await route.abort();
    } else await route.continue();
  });
  await context.tracing.start({ screenshots: true, snapshots: false, sources: false }); traceStarted = true;
  const open = async fault => {
    await page.goto(server.baseURL + "/?test=1" + (direct ? "&directory=1" : "") + (fault ? "&fault=" + fault : ""));
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 });
  };
  const select = async file => {
    report.inputSelections ??= []; assert.ok(report.inputSelections.length < 8);
    report.inputSelections.push(await selectOwnedLocalBrowserFile(page, file, runtime.directory));
    await page.locator('[data-testid="format-select"]').selectOption("docx-to-html");
  };
  const leftovers = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(), names = [];
    for await (const [name] of root.entries()) if (name.startsWith("within-")) names.push(name); return names; });
  const waitEmpty = () => page.waitForFunction(async () => { const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) if (name.startsWith("within-")) return false; return true; }, undefined, { timeout: 10000 });
  const directCompletion = () => page.evaluate(() => window.__WITHIN_NEW_DOCX_COMPLETION__({
    getState: () => window.__WITHIN_TEST__.getState(),
    start: () => document.querySelector('[data-testid="convert-button"]').click(),
    nextFrame: () => new Promise(resolve => requestAnimationFrame(resolve)), now: () => performance.now(),
  }));
  const directObservation = async () => {
    const observation = await page.evaluate(() => window.__WITHIN_DOCX_DESTINATIONS__?.at(-1));
    assert.equal(observation?.mode, "handle"); assert.equal(observation.actualFileHandle, true);
    report.destinationObservations ??= []; assert.ok(report.destinationObservations.length < 16);
    report.destinationObservations.push(observation); return observation;
  };
  await open(); report.loadedIdle = await stable(); controlStart = Date.now();
  if (memoryDiagnostic) {
    report.scope = "Diagnostic-only unchanged styled inputs/settings: three small conversions then first full large conversion, phase DOM/realm/native allocator observations; NOT qualification or a speed benchmark";
    cleanupDiagnostic = await createDocxCleanupDiagnostic({ page, context, browser, realms: realmSampler,
      nativeSnapshot: async () => { await drain(); return samples.at(-1) ?? null; },
      archiveDirectory: path.join(root, "output/playwright"), stamp });
    await cleanupDiagnostic.sample("loaded");
  }
  timer = setInterval(() => {
    void drain().catch(error => { observerError ??= error; rejectSafetyStop(error); });
    if (scaling && Math.floor(Date.now() / 500) % 4 === 0) void sampleRealms().catch(error => { observerError ??= error; rejectSafetyStop(error); });
  }, 500);
  const success = async previous => {
    const started = Date.now();
    if (direct) await Promise.race([safetyStop, directCompletion()]);
    else {
      await page.locator('[data-testid="convert-button"]').click();
      await page.waitForFunction(old => { const state = window.__WITHIN_TEST__?.getState(); return state?.jobState === "complete" && state.opfsName && state.opfsName !== old; }, previous, { timeout: 30000 });
    }
    const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
    assert.equal(state.error, null); assert.equal(state.metrics.pendingOperations, 0); assert.equal(state.metrics.queuedBytes, 0);
    assert.ok(state.metrics.peakPendingOperations <= 1); assert.ok(state.metrics.maxReadChunkBytes <= 262144); assert.ok(state.metrics.maxWriteChunkBytes <= 65536);
    const observation = direct ? await directObservation() : null;
    const name = direct ? assertDirectDocxCompletion(state, observation, report.directWriterImplementation) : state.opfsName;
    const binding = await bindOpfsOutputValidationBacking(page, profile, name, state.metrics.outputBytes);
    const caseRow = { kind: "complete-unvalidated", outputBytes: state.metrics.outputBytes, metrics: state.metrics, binding: binding.proof };
    if (direct) caseRow.destinationObservation = observation;
    report.cases.push(caseRow);
    const validated = JSON.parse((await execute(python, validateArgs(binding.file), { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
    if (tableStyleControl && !report.savedTableCss) report.savedTableCss = await verifySavedTableCss(binding.file, context, validated);
    await assertOpfsOutputValidationBackingUnchanged(binding);
    caseRow.validated = validated; caseRow.kind = "complete";
    await page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), name);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 });
    if (smallSemantic) {
      assert.ok(state.warnings.some(message => message.includes("Legacy horizontal merges")));
      assert.ok(state.metrics.peakQueuedBytes <= 65536);
      if (tableVertical) {
        assert.deepEqual(validated.rowSpans, [2]); assert.deepEqual(validated.columnSpans, [2]);
        assert.ok(validated.rowSpanDigitsByteOffset < 4096 && report.tableFixture.anchorContentBytes > 2 * 65536);
        assert.equal(validated.outputBytes, state.metrics.outputBytes);
        assert.equal(validated.allTextAndPostPatchTailVerified, true);
        assert.equal(state.metrics.maxWriteChunkBytes, 65536);
      }
      if (tableShadingControl) {
        assert.equal(report.tableFixture.shadingDeclarations, tableStyleControl ? 9 : 8);
        assert.equal(validated.tableShadingCases, 7);
        assert.equal(validated.allShadingScopesAndPatchedMergeVerified, true);
        assert.ok(state.warnings.some(message => message.includes("different continuation shading")));
        assert.ok(state.warnings.some(message => message.includes("patterned or malformed DOCX shading")));
      }
      if (tableStyleControl) {
        assert.equal(validated.styleCellCases, 12);
        assert.equal(validated.styleCascadeAndFinalRowCssVerified, true);
      }
      if (tableConditionControl) {
        assert.equal(report.tableFixture.conditionalMaskDeclarations, 6);
        assert.equal(validated.explicitConditionalFillCases, 5);
      }
      if (numberingControl) {
        assert.equal(validated.semanticCases, 18); assert.equal(validated.allLabelsTextLevelsAndValuesVerified, true);
        assert.equal(validated.nestedHtmlListsAndTablesVerified, true);
        assert.ok(state.warnings.some(message => message.includes("instance continuation")));
      }
      if (styledMarkerControl) {
        assert.equal(validated.styledMarkerCases, 13);
        assert.equal(validated.allMarkerStylesAndParagraphIsolationVerified, true);
      }
      if (hyperlinkFeature) {
        assert.equal(validated.semanticCases, 10); assert.equal(validated.allHyperlinksBookmarksTextAndEmphasisVerified, true);
        assert.equal(validated.unsafeTargetsInactive, true); assert.equal(validated.nestedHtmlTablesVerified, true);
        assert.ok(state.warnings.some(message => message.startsWith("Unsafe or unsupported DOCX link targets")));
        assert.ok(!state.warnings.some(message => message.includes("absent or excluded bookmarks")));
      }
      if (colorControl) {
        assert.equal(validated.semanticCases, DOCX_COLOR_CASES);
        assert.equal(validated.allRunTextColorAndEmphasisVerified, true);
        assert.equal(validated.bytes, state.metrics.outputBytes);
        assert.equal(state.metrics.maxWriteChunkBytes, 65536);
        assert.equal(state.warnings.filter(message => message.startsWith("A DOCX text theme color could not be resolved")).length, 1);
        if (colorAlignmentControl) {
          assert.equal(validated.alignmentCases, DOCX_PARAGRAPH_ALIGNMENT_CASES);
          assert.equal(validated.allParagraphAlignmentAndStructureVerified, true);
          assert.equal(state.warnings.filter(message => message.includes("have no equivalent")).length, 1);
        }
        if (runVerticalControl) {
          assert.equal(validated.verticalSegments, DOCX_COLOR_CASES);
          assert.equal(validated.allRunVerticalAlignmentVerified, true);
        }
        if (runHighlightControl) {
          assert.equal(validated.highlightSegments, DOCX_COLOR_CASES);
          assert.equal(validated.allRunHighlightingAndClearsVerified, true);
          assert.ok(state.warnings.some(message => message.startsWith("Direct and inherited Word text highlighting")));
        }
        if (runShadingControl) {
          assert.equal(validated.shadingSegments, DOCX_COLOR_CASES);
          assert.equal(validated.allRunShadingAndHighlightPrecedenceVerified, true);
          caseRow.warningDisclosure = state.warnings;
          assert.ok(state.warnings.some(message => message.includes("Highlighting takes precedence over supported solid run shading") &&
            message.includes("Exact Word font metrics") && message.includes("leading and trailing edges")));
          assert.equal(state.warnings.filter(message => message.startsWith("Some patterned or malformed DOCX shading")).length, 1);
          assert.equal(state.warnings.filter(message => message.startsWith("A DOCX shading theme color could not be resolved")).length, 1);
        }
        if (paragraphShadingControl) {
          assert.equal(validated.paragraphShadingCases, DOCX_PARAGRAPH_ALIGNMENT_CASES);
          assert.equal(validated.paragraphAndRunShadingScopesVerified, true);
          assert.ok(state.warnings.some(message => message.includes("exact Word paragraph extents")));
        }
      }
      await waitEmpty(); assert.deepEqual(await leftovers(), []);
      const cleanup = await Promise.race([safetyStop, stable()]); await drain();
      caseRow.smallRunMemory = summarizeDocxHtmlRunMemory(samples, started, Date.now(), report.blankBaseline, report.loadedIdle, cleanup);
      assert.ok(caseRow.smallRunMemory.incrementalPrivateMiB <= 250);
      assert.ok(caseRow.smallRunMemory.cleanupDeltaFromLoadedMiB <= scalingPlan.cleanupRecoveryLimitMiB);
    }
    return name;
  };
  if (scaling) {
    if (emphasisControl) {
      await select(emphasisFixture);
      for (let repeat = 1; repeat <= 3; repeat++) {
        const started = Date.now(); await Promise.race([safetyStop, directCompletion()]);
        const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        assert.equal(state.error, null); assert.equal(state.metrics.pendingOperations, 0); assert.equal(state.metrics.queuedBytes, 0);
        assert.ok(state.metrics.maxReadChunkBytes <= 262144 && state.metrics.maxWriteChunkBytes <= 65536);
        assert.equal(state.metrics.peakPendingOperations, 1); assert.ok(state.metrics.peakQueuedBytes <= 65536);
        const observation = await directObservation(), name = assertDirectDocxCompletion(state, observation, report.directWriterImplementation);
        const binding = await bindOpfsOutputValidationBacking(page, profile, name, state.metrics.outputBytes);
        const row = { repeat, outputBytes: state.metrics.outputBytes, metrics: state.metrics, destinationObservation: observation, binding: binding.proof, warnings: state.warnings };
        report.emphasisControl.cases.push(row);
        assert.ok(state.warnings.includes(`DOCX outline metadata read ${report.emphasisControl.generated.styleDefinitions} style definitions from a referenced internal package part.`));
        row.validated = JSON.parse((await execute(python, [path.join(root, "scripts/lib/docx-emphasis-fixtures.py"), "validate", binding.file], { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
        await assertOpfsOutputValidationBackingUnchanged(binding);
        await page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), name);
        await waitEmpty(); assert.deepEqual(await leftovers(), []);
        await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 });
        const cleanup = await Promise.race([safetyStop, stable()]); await drain();
        row.smallRunMemory = summarizeDocxHtmlRunMemory(samples, started, Date.now(), report.blankBaseline, report.loadedIdle, cleanup);
        assert.ok(row.smallRunMemory.incrementalPrivateMiB <= 250);
        assert.ok(row.smallRunMemory.cleanupDeltaFromLoadedMiB <= scalingPlan.cleanupRecoveryLimitMiB, "Unchanged96MiB emphasis cleanup gate");
      }
      assert.equal(new Set(report.emphasisControl.cases.map(row => row.validated.sha256)).size, 1);
    }
    for (const fixture of scalingInputs) {
      await select(fixture.file);
      let previous = null;
      for (let repeat = 1; repeat <= scalingPlan.repeats; repeat++) {
        const diagnoseLarge = memoryDiagnostic && fixture.paragraphs === scalingPlan.paragraphs.at(-1);
        if (diagnoseLarge) await cleanupDiagnostic.sample("before-large");
        const started = Date.now();
        if (direct) await Promise.race([safetyStop, directCompletion()]);
        else {
          await page.locator('[data-testid="convert-button"]').click();
          await Promise.race([safetyStop, page.waitForFunction(old => {
            const s = window.__WITHIN_TEST__?.getState(); return s?.jobState === "complete" && s.opfsName && s.opfsName !== old;
          }, previous, { timeout: scalingPlan.conversionTimeoutMs })]);
        }
        const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        if (diagnoseLarge) await cleanupDiagnostic.sample("complete");
        assert.equal(state.error, null); assert.equal(state.metrics.pendingOperations, 0); assert.equal(state.metrics.queuedBytes, 0);
        assert.equal(state.metrics.inputBytes, fixture.bytes); assert.ok(state.metrics.maxReadChunkBytes <= 262144);
        assert.ok(state.metrics.maxWriteChunkBytes <= 65536); assert.ok(state.metrics.peakQueuedBytes <= 65536); assert.equal(state.metrics.peakPendingOperations, 1);
        const row = { kind: "complete-unvalidated", paragraphs: fixture.paragraphs, repeat, sourceBytes: fixture.bytes,
          sourceSha256: fixture.sha256, outputBytes: state.metrics.outputBytes, metrics: state.metrics,
          storageBeforeValidation: await page.evaluate(async () => { const s = await navigator.storage.estimate(); return { usage: s.usage ?? null, quota: s.quota ?? null }; }) };
        report.cases.push(row);
        if (outlineControl) {
          row.outlineWarnings = state.warnings;
          assert.ok(state.warnings.includes("DOCX outline metadata read 257 style definitions from a referenced internal package part."));
          assert.equal(fixture.generated.referencedOutlineStyleDefinitions, 257);
        }
        const observation = direct ? await directObservation() : null;
        const name = direct ? assertDirectDocxCompletion(state, observation, report.directWriterImplementation) : state.opfsName;
        if (direct) row.destinationObservation = observation;
        const binding = await bindLargeDocumentOutputValidationBacking(page, profile, name, state.metrics.outputBytes);
        row.binding = binding.proof;
        if (diagnoseLarge) await cleanupDiagnostic.sample("bound");
        row.validated = JSON.parse((await execute(python, [scalingFixtureHelper, "validate", binding.file, String(fixture.paragraphs)],
          { cwd: root, env, windowsHide: true, timeout: scalingPlan.validatorTimeoutMs, maxBuffer: 32768 })).stdout);
        await assertOpfsOutputValidationBackingUnchanged(binding);
        if (diagnoseLarge) await cleanupDiagnostic.sample("validated");
        assert.equal(row.validated.bytes, row.outputBytes); assert.equal(row.validated.paragraphs, fixture.paragraphs);
        if (fixture.paragraphs === scalingPlan.paragraphs.at(-1)) assert.ok(row.outputBytes > 100 * 1024 ** 2);
        await page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), name);
        await waitEmpty(); assert.deepEqual(await leftovers(), []);
        await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 });
        if (diagnoseLarge) await cleanupDiagnostic.sample("deleted");
        // Natural stable observation only: no forced GC, service changes, page
        // replacement or baseline substitution to hide retained allocations.
        const cleanup = await Promise.race([safetyStop, stable()]);
        await drain();
        row.runMemory = summarizeDocxHtmlRunMemory(samples, started, Date.now(), report.blankBaseline, report.loadedIdle, cleanup);
        row.kind = "complete";
        if (diagnoseLarge) {
          // Freeze the ORIGINAL stable window before any later observation. The
          // added delay is diagnostic, never a replacement cleanup acceptance.
          controlEnd = Date.now(); report.firstCleanupWithinGate = row.runMemory.cleanupDeltaFromLoadedMiB <= scalingPlan.cleanupRecoveryLimitMiB;
          await cleanupDiagnostic.sample("cleanup-first");
          await Promise.race([safetyStop, pause(45000)]);
          await cleanupDiagnostic.sample("cleanup-plus45s");
          assert.ok(row.runMemory.incrementalPrivateMiB <= 250);
          assert.ok(report.firstCleanupWithinGate, "Unchanged96MiB FIRST cleanup recovery gate; later diagnostic cannot override");
          const complete = new Error("Changed diagnostic complete; remaining qualification deliberately not executed");
          complete.code = "DOCX_DIAGNOSTIC_COMPLETE"; throw complete;
        }
        assert.ok(row.runMemory.incrementalPrivateMiB <= 250);
        assert.ok(row.runMemory.cleanupDeltaFromLoadedMiB <= scalingPlan.cleanupRecoveryLimitMiB, "Unchanged96MiB cleanup recovery gate");
        row.realmsAfterCleanup = await realmSampler.sample();
        previous = name;
      }
      const hashes = report.cases.filter(c => c.kind === "complete" && c.paragraphs === fixture.paragraphs).map(c => c.validated.sha256);
      assert.equal(hashes.length, scalingPlan.repeats); assert.equal(new Set(hashes).size, 1);
    }
  } else if (!cancellationOnly) {
    await select(input); let previous = null; for (let n = 0; n < 3; n++) previous = await success(previous);
  }
  if (outlineControl) {
    await select(outlineFixture);
    for (let repeat = 1; repeat <= 3; repeat++) {
      const started = Date.now();
      await Promise.race([safetyStop, directCompletion()]);
      const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
      assert.ok(state.metrics.maxReadChunkBytes <= 262144 && state.metrics.maxWriteChunkBytes <= 65536);
      assert.equal(state.metrics.pendingOperations, 0); assert.equal(state.metrics.queuedBytes, 0);
      assert.equal(state.metrics.peakPendingOperations, 1); assert.ok(state.metrics.peakQueuedBytes <= 65536);
      const observation = await directObservation(), name = assertDirectDocxCompletion(state, observation, report.directWriterImplementation);
      const binding = await bindOpfsOutputValidationBacking(page, profile, name, state.metrics.outputBytes);
      const row = { repeat, outputBytes: state.metrics.outputBytes, metrics: state.metrics, destinationObservation: observation, binding: binding.proof };
      row.outlineWarnings = state.warnings;
      assert.ok(state.warnings.includes(`DOCX outline metadata read ${report.outlineControl.generated.styleDefinitions} style definitions from a referenced internal package part.`));
      report.outlineControl.cases.push(row);
      row.validated = JSON.parse((await execute(python, [path.join(root, "scripts/lib/docx-outline-fixtures.py"), "validate", binding.file],
        { cwd: root, env, windowsHide: true, timeout: 10000, maxBuffer: 32768 })).stdout);
      await assertOpfsOutputValidationBackingUnchanged(binding);
      await page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), name);
      await waitEmpty(); assert.deepEqual(await leftovers(), []);
      await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 });
      if (outlineSmall) {
        const cleanup = await Promise.race([safetyStop, stable()]); await drain();
        row.smallRunMemory = summarizeDocxHtmlRunMemory(samples, started, Date.now(), report.blankBaseline, report.loadedIdle, cleanup);
        assert.ok(row.smallRunMemory.incrementalPrivateMiB <= 250);
        assert.ok(row.smallRunMemory.cleanupDeltaFromLoadedMiB <= scalingPlan.cleanupRecoveryLimitMiB, "Unchanged96MiB small-heading cleanup gate");
      }
    }
    assert.equal(new Set(report.outlineControl.cases.map(c => c.validated.sha256)).size, 1);
  }
  await select(cancellation);
  let armed;
  if (payloadControl) {
    const trigger = await page.evaluate(() => window.__WITHIN_PAYLOAD_CANCEL__({
      getState: () => window.__WITHIN_TEST__.getState(),
      start: () => document.querySelector('[data-testid="convert-button"]').click(),
      cancel: () => {
        const button = [...document.querySelectorAll("button")].find(node => node.textContent.trim() === "Cancel safely");
        if (!button || button.disabled) throw new Error("Production cancel button unavailable"); button.click();
      },
      nextFrame: () => new Promise(resolve => requestAnimationFrame(resolve)), now: () => performance.now(),
    }));
    armed = trigger.armedMetrics; report.cancellationTrigger = trigger.method;
  } else {
    await page.locator('[data-testid="convert-button"]').click();
    await page.waitForFunction(() => { const s = window.__WITHIN_TEST__?.getState(); return s?.jobState === "running" && s.metrics?.outputBytes >= 65536; }, undefined, { timeout: 30000 });
    armed = await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
    await page.getByRole("button", { name: "Cancel safely", exact: true }).click();
  }
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().jobState === "cancelled", undefined, { timeout: 30000 });
  await waitEmpty(); assert.deepEqual(await leftovers(), []); report.cases.push({ kind: "payload-cancel", armedMetrics: armed,
    metrics: await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics), leftovers: [],
    ...(direct ? { destinationObservation: await directObservation() } : {}) });
  await open("write"); await select(input); await page.locator('[data-testid="convert-button"]').click();
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().jobState === "error", undefined, { timeout: 30000 });
  const failure = await page.evaluate(() => window.__WITHIN_TEST__.getState()); assert.ok(failure.error); await waitEmpty(); assert.deepEqual(await leftovers(), []);
  report.cases.push({ kind: "write-error", message: failure.error, leftovers: [],
    ...(direct ? { metrics: failure.metrics, destinationObservation: await directObservation() } : {}) });
  await open(); await select(input); await success(null); assert.deepEqual(await leftovers(), []);
  controlEnd = Date.now(); clearInterval(timer); timer = null; await drain(); await monitor.close(); report.nativeObserverOwnership = monitor.ownershipSummary(); monitor = null;
  assert.equal(observerError, null); const active = samples.filter(s => Date.parse(s.timestamp) >= controlStart && Date.parse(s.timestamp) <= controlEnd);
  const valid = active.filter(s => s.privateBytes !== null && s.processes); assert.ok(valid.length > 0);
  const peak = valid.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  report.memory = { peak, validSamples: valid.length, unavailableSamples: active.length - valid.length,
    incrementalPrivateMiB: (peak.privateBytes - report.blankBaseline.privateBytes) / 1048576, limitMiB: 250,
    windowStart: new Date(controlStart).toISOString(), windowEnd: new Date(controlEnd).toISOString(),
    scope: scaling ? "sampled-complete-tree-progressive-document-control-with-repeats-and-cleanup-not-full-route-acceptance" : "sampled-complete-tree-small-control-not-stress-acceptance" };
  assert.ok(report.memory.incrementalPrivateMiB <= 250); assert.deepEqual(report.forbiddenRequests, []);
  if (!scaling) assert.equal(new Set(report.cases.filter(c => c.kind === "complete").map(c => c.validated.sha256)).size, 1);
  if (!tableSmall) { report.screenshot = `output/playwright/${stamp}-docx-html-complete.png`; await page.screenshot({ path: path.join(root, report.screenshot), fullPage: true }); }
  report.status = scaling ? "passed-private-progressive-docx-html-control-not-full-route-qualification" : "passed-private-small-docx-html-production-control-not-public-qualification";
  if (cancellationOnly) report.status = "passed-changed-docx-html-payload-cancel-write-recovery-control-not-scaling-or-promotion";
  if (direct) { report.status = outlineSmall ? "passed-private-native-heading-and-recovery-control-not-scaling-or-promotion" : "passed-private-direct-handle-docx-html-scaling-control-not-native-picker-or-promotion"; report.directHandleWriterControlVerified = !outlineSmall; }
  if (tableSmall) {
    report.status = tableVertical ? "passed-private-docx-vertical-span-patch-and-recovery-not-scaling-or-promotion"
      : "passed-private-docx-table-spans-and-recovery-control-not-scaling-or-promotion";
    report.directHandleWriterControlVerified = false;
    report.smallDirectHandleWriterVerified = true;
  }
  if (scaling) report.completedDocumentScalingControlVerified = true;
  if (numberingControl) report.status = "passed-private-docx-numbering-and-recovery-not-scaling-or-promotion";
  if (tableShadingControl) report.status = "passed-private-docx-table-shading-and-recovery-not-scaling-or-promotion";
  if (tableStyleControl) report.status = "passed-private-docx-table-style-shading-and-recovery-not-scaling-or-promotion";
  if (tableConditionControl) report.status = "passed-private-docx-explicit-table-conditions-and-recovery-not-scaling-or-promotion";
  if (styledMarkerControl) report.status = "passed-private-docx-marker-styles-and-recovery-not-scaling-or-promotion";
  if (colorControl) report.status = "passed-private-docx-color-and-recovery-not-scaling-or-promotion";
  if (colorAlignmentControl) report.status = "passed-private-docx-color-alignment-and-recovery-not-scaling-or-promotion";
  if (runVerticalControl) report.status = "passed-private-docx-color-alignment-vertical-and-recovery-not-scaling-or-promotion";
  if (runHighlightControl) report.status = "passed-private-docx-highlight-and-recovery-not-scaling-or-promotion";
  if (runShadingControl) report.status = "passed-private-docx-shading-and-recovery-not-scaling-or-promotion";
  if (paragraphShadingControl) report.status = "passed-private-docx-paragraph-shading-and-recovery-not-scaling-or-promotion";
  if (hyperlinkControl) report.status = "passed-private-docx-hyperlinks-and-recovery-not-scaling-or-promotion";
  if (hyperlinkScaling) report.status = hyperlinkFresh ? "passed-private-docx-hyperlink-fresh-largest-control-not-full-route" : "passed-private-docx-hyperlink-scaling-repeats-not-full-route";
  if (hyperlinkFresh) { report.completedDocumentScalingControlVerified = false; report.freshLargestDocumentControlVerified = true; }
  if (outlineControl) report.outlineControlVerified = !outlineSmall;
  if (outlineSmall) report.smallNativeHeadingRecoveryVerified = true;
  if (emphasisControl) report.inheritedEmphasisControlVerified = true;
  if (benchmark) {
    const candidate = report.performanceCandidate, bytes = await readFile(path.join(root, candidate.baseline));
    assert.equal(sha(bytes), candidate.baselineSha256); const baseline = JSON.parse(bytes);
    assert.equal(baseline.status, "passed-private-direct-handle-docx-html-scaling-control-not-native-picker-or-promotion");
    assertInstalledChromePinsEqual(baseline.browserBefore, report.browserBefore);
    for (const file of ["workers/docx-html-conversion.ts", "workers/docx-conversion.ts", "workers/random-access-destination.ts",
      "workers/direct-file-writer.worker.ts", "workers/direct-writer-protocol.ts", "lib/capability-registry.ts", "package-lock.json", "app/converter/ConverterApp.tsx"])
      assert.equal(report.sourcePins[file], baseline.sourcePins[file], "Only private DOCX destination selection/diagnostics may differ: " + file);
    const before = baseline.cases.filter(c => c.runMemory), after = report.cases.filter(c => c.runMemory);
    assert.equal(before.length, 6); assert.equal(after.length, 6);
    for (let n = 0; n < 6; n++) {
      for (const key of ["paragraphs", "repeat", "sourceBytes", "sourceSha256", "outputBytes"]) assert.equal(after[n][key], before[n][key]);
      assert.equal(after[n].validated.sha256, before[n].validated.sha256);
    }
    const medianLarge = rows => rows.filter(c => c.paragraphs === scalingPlan.paragraphs.at(-1)).map(c => c.metrics.elapsedMs).sort((a, b) => a - b)[1];
    candidate.baselineLargeMedianMs = medianLarge(before); candidate.candidateLargeMedianMs = medianLarge(after);
    candidate.observedMedianImprovement = 1 - candidate.candidateLargeMedianMs / candidate.baselineLargeMedianMs;
    assert.ok(candidate.observedMedianImprovement >= candidate.minimumLargeMedianImprovement, "Reject candidate without preregistered10% median gain");
    candidate.identicalInputSettingsAndOutputHashesVerified = true; candidate.accepted = true;
  }
} catch (error) {
  if (memoryDiagnostic && error.code === "DOCX_DIAGNOSTIC_COMPLETE") report.status = "completed-private-cleanup-diagnostic-not-acceptance";
  else { report.status = "failed-not-acceptance"; report.failures.push(String(error.stack ?? error)); process.exitCode = 1; }
  controlEnd ??= Date.now();
}
finally {
  clearInterval(timer); await pending?.catch(() => {});
  if (cleanupDiagnostic) {
    try { await cleanupDiagnostic.close(); }
    catch (error) { report.diagnosticCleanupErrors = boundedErrorDetails(error); report.failures.push("Diagnostic cleanup: " + error); report.status = "failed-not-acceptance"; process.exitCode = 1; }
    finally { report.cleanupDiagnostic = cleanupDiagnostic.report(); }
  }
  if (monitor) {
    try { await monitor.close(); }
    catch (error) { report.observerCleanupErrors = boundedErrorDetails(error); report.failures.push("Observer cleanup: " + error); }
    finally { report.nativeObserverOwnership = monitor.ownershipSummary(); }
  }
  await realmPending?.catch(() => {});
  if (realmSampler) { report.realmObserverOwnership = realmSampler.ownershipSummary(); realmSampler.close(); }
  if (scaling) report.realmObservations = realmObservations;
  try {
    if (page && !page.isClosed() && server && new URL(page.url()).origin === server.baseURL) {
      if (payloadControl && report.status === "failed-not-acceptance") report.failedJobState = await page.evaluate(() => {
        const s = window.__WITHIN_TEST__?.getState(); return s ? { jobState: s.jobState, workerStatus: s.workerStatus,
          metrics: s.metrics, error: s.error, warnings: s.warnings } : null;
      });
      report.jobCleanup = await cancelBrowserConversionBeforeCleanup(page);
      await page.evaluate(async () => { const root = await navigator.storage.getDirectory();
        for await (const [name] of root.entries()) if (name.startsWith("within-test-") || name.startsWith("within-stage-")) await root.removeEntry(name, { recursive: true }); });
    } else if (page && !page.isClosed()) report.browserDataCleanupSkippedOutsideAppOrigin = true;
    if (traceStarted) {
      const pathName = report.status === "failed-not-acceptance" ? path.join(root, "output/playwright", `${stamp}-docx-html-failure.zip`) : undefined;
      await context.tracing.stop(pathName ? { path: pathName } : {}); if (pathName) report.failureTrace = path.relative(root, pathName); traceStarted = false;
    }
  } catch (error) { report.failures.push("Browser data cleanup: " + error); report.status = "failed-not-acceptance"; process.exitCode = 1; }
  await finishOwnedCleanup([
    async () => {
      if (chromeBirth) {
        const observedPids = [...new Set(samples.flatMap(sample => (sample.processes ?? []).map(p => p.pid)))];
        const cleanup = tableStyleControl && browser?.isConnected() ? cleanupOwnedEdgeChromium : cleanupOwnedChromium;
        report.browserCleanup = await cleanup({ identity: chromeBirth, observedPids,
          requestGracefulClose: cleanup === cleanupOwnedEdgeChromium ? async () => {
            const abort = new AbortController();
            const deadline = setTimeout(() => abort.abort(new Error("Owned Browser.close exceeded 2500 ms")), 2500);
            try {
              await Promise.race([(async () => {
                const session = await browser.newBrowserCDPSession();
                abort.signal.throwIfAborted();
                await session.send("Browser.close");
              })(), new Promise((_, reject) => abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true }))]);
            } finally { clearTimeout(deadline); }
          } : undefined,
          disconnect: async () => { await browser?.close(); } });
        if (smallSemantic && report.browserCleanup.status !== "owned-observed-pids-absent") {
          const pids = report.browserCleanup.observedPids;
          report.browserBirthReconciliation = reconcileChromiumBirths({ identity: chromeBirth, observedPids: pids,
            samples, current: await queryObservedPidCensus(pids) });
        }
        assert.ok(report.browserCleanup.status === "owned-observed-pids-absent" || report.browserBirthReconciliation?.allObservedBirthsAbsent,
          "Observed browser identities were not proven absent");
      } else await browser?.close();
    },
    async () => { if (server) report.serverCleanup = await server.close(); },
  ]).catch(error => { report.ownedProcessCleanupErrors = boundedErrorDetails(error); report.failures.push("Owned process cleanup: " + error); report.status = "failed-not-acceptance"; process.exitCode = 1; });
  try {
    assert.ok(!chrome || report.browserCleanup?.status === "owned-observed-pids-absent" || report.browserBirthReconciliation?.allObservedBirthsAbsent,
      "Never remove profile while observed owned processes may remain");
    if (runtime) { await runtime.close(); report.ownedRuntimeRemoved = true; }
    for (const [file, digest] of Object.entries(report.sourcePins)) assert.equal(await hashFile(path.join(root, file)), digest);
    if (report.browserBefore) { report.browserAfter = await inspectInstalledChromePin(); assertInstalledChromePinsEqual(report.browserBefore, report.browserAfter); }
  } catch (error) { report.failures.push("Runtime/source protection: " + error); report.status = "failed-not-acceptance"; process.exitCode = 1; }
  try { report.protectedOriginalAfter = await original(); assert.deepEqual(report.protectedOriginalAfter, report.protectedOriginalBefore); }
  catch (error) { report.failures.push("Protected original: " + error); report.status = "failed-not-acceptance"; process.exitCode = 1; }
  const raw = Buffer.from(JSON.stringify(samples)), packed = gzipSync(raw);
  if (scaling && report.blankBaseline && report.loadedIdle) {
    for (const row of report.cases.filter(c => c.runMemory)) {
      const online = row.runMemory;
      row.onlineSampleCounts = { validSamples: online.validSamples, unavailableSamples: online.unavailableSamples };
      // A sample may finish after an online drain although its start timestamp
      // is within that run. Finalize from the immutable complete raw journal.
      row.runMemory = summarizeDocxHtmlRunMemory(samples, Date.parse(online.windowStart), Date.parse(online.windowEnd),
        report.blankBaseline, report.loadedIdle, online.cleanupStable);
      if (row.runMemory.incrementalPrivateMiB > 250 || row.runMemory.cleanupDeltaFromLoadedMiB > scalingPlan.cleanupRecoveryLimitMiB) {
        report.status = "failed-not-acceptance"; report.failures.push("Finalized native journal fails unchanged primary/cleanup gate"); process.exitCode = 1;
      }
    }
  }
  if (!report.memory && controlStart !== null && report.blankBaseline) {
    const active = samples.filter(row => Date.parse(row.timestamp) >= controlStart && Date.parse(row.timestamp) <= controlEnd);
    const valid = active.filter(row => row.privateBytes !== null && row.processes);
    if (valid.length) {
      const peak = valid.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
      report.memory = { peak, validSamples: valid.length, unavailableSamples: active.length - valid.length,
        incrementalPrivateMiB: (peak.privateBytes - report.blankBaseline.privateBytes) / 1048576, limitMiB: 250,
        windowStart: new Date(controlStart).toISOString(), windowEnd: new Date(controlEnd).toISOString(),
        scope: "failed-partial-control-window-not-completion-or-acceptance" };
    }
  }
  // Heading controls have separate cases, but the same late native replies
  // must be reconciled against their original immutable run windows as scaling.
  if (report.blankBaseline && report.loadedIdle) for (const row of [...report.outlineControl?.cases ?? [], ...report.emphasisControl?.cases ?? [], ...(smallSemantic ? report.cases : [])]) {
    if (!row.smallRunMemory) continue;
    const online = row.smallRunMemory;
    row.onlineSampleCounts = { validSamples: online.validSamples, unavailableSamples: online.unavailableSamples };
    row.smallRunMemory = summarizeDocxHtmlRunMemory(samples, Date.parse(online.windowStart), Date.parse(online.windowEnd),
      report.blankBaseline, report.loadedIdle, online.cleanupStable);
    if (row.smallRunMemory.incrementalPrivateMiB > 250 || row.smallRunMemory.cleanupDeltaFromLoadedMiB > scalingPlan.cleanupRecoveryLimitMiB) {
      report.status = "failed-not-acceptance"; report.failures.push("Finalized native small-control journal fails unchanged primary/cleanup gate"); process.exitCode = 1;
    }
  }
  const archive = `evidence/${stamp}-docx-html-native-samples.json.gz`;
  await writeFile(path.join(root, archive), packed, { flag: "wx" });
  report.nativeArchive = { file: archive, bytes: packed.length, sha256: sha(packed), decodedBytes: raw.length, decodedSha256: sha(raw) };
  if (scaling) {
    const base = `evidence/${stamp}-docx-html-scaling`;
    report.readableReport = base + ".html"; report.csvReport = base + ".csv";
    const csv = ["paragraphs,repeat,sourceBytes,outputBytes,elapsedMs,incrementalPrivateMiB,cleanupDeltaFromLoadedMiB", ...report.cases.filter(c => c.runMemory).map(c =>
      [c.paragraphs, c.repeat, c.sourceBytes, c.outputBytes, c.metrics.elapsedMs, c.runMemory.incrementalPrivateMiB, c.runMemory.cleanupDeltaFromLoadedMiB].join(","))].join("\n") + "\n";
    await writeFile(path.join(root, report.csvReport), csv, { flag: "wx" });
    await writeFile(path.join(root, report.readableReport), renderDocxHtmlScalingSummary(report), { flag: "wx" });
  }
  report.finishedAt = new Date().toISOString(); const file = path.join(root, "evidence", `${stamp}-docx-html-qualification.json`);
  await writeFile(file, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ path: path.relative(root, file), status: report.status, cases: report.cases.map(c => c.kind), memory: report.memory?.incrementalPrivateMiB, failures: report.failures }));
}
