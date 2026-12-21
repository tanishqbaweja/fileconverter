# Release closure — original scope, not a reduced MVP

## Current release decision — 2026-12-21: hold

Use [the current checkpoint](CURRENT_STATUS.md) and the
[requirement audit](REMAINING_WORK.md) before reopening any historical gate.

The [H.264/AAC-only MP4 route](evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4-scale.html)
is now public through 5,420,421,371 bytes per file. The normal package
passed all three saves and both late interruptions at +177.164 MiB worst
active; +348.949 MiB between jobs. The 405-profile
catalogue still excludes the general MKV → MP4 writer. This separate
engine does not resolve the full-size HEVC failures in B06.

The [5.42 GB single-slot trial](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-scale.html)
verified three identical MP4s with +168.844 MiB worst active memory.
The whole session peaked at +359.996 MiB outside the conversions.
The original automatic cleanup check failed after Chrome exited;
[recovery](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-cleanup.json) is separate.
The [clean session](evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4-scale.html) then passed both
interruptions after 4 GiB, recovery saves and automatic cleanup.
Worst active +168.047 MiB; between saves +337.934 MiB. The exact-size
private admission exception was not used in the production run. This input
has a different startup bitrate.

The [5.39 GB AVC candidate](evidence/2026-12-21T11-05-38-048Z-mkv-avc-mp4-scale.html)
now has one fully verified output. Its second save exceeded the limit
after Chrome started its model service. The private probe change fixes
startup timestamps, not the service peak. That engine remains private.
Large MKVs with a detected opening timing warning are excluded.

- **B06: large video.** The [10.055 GB H.264 trial](evidence/2026-12-21T12-36-57-240Z-mkv-avc-mp4-scale.html)
  stopped at +253.863 MiB on its first save. Through cancellation
  the full tree peaked at +416.512 MiB, including 270.656 MiB from
  Chrome's model service. No MP4 retained or validated.
  The [corrected MP4 repeat](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-comparison.html)
  failed at 9.51 GB (382.535 MiB). The [full HEVC MOV repeat](evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats-summary.html)
  also failed (329.309 MiB). A [blank control](evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child-comparison.html)
  exceeded the entire 250 MiB budget without loading the site. Service
  attribution is proven for the MP4 failure, not for MOV. The limit,
  early stable blank and full process list stay unchanged.
  [On-demand worker restart](evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats.html)
  also exceeded the limit on the third 2.96 GB save (375.336 MiB).
  The late child in that session has no confirmed role.
  [MPEG-TS copy](evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats-comparison.html) passed one
  full-file recovery, but process-birth readings were missing in the
  initial repeat series. The [new complete census](evidence/2026-12-21T05-09-53-140Z-mpeg-ts-census.html)
  caught 11 over-limit readings, peaking at 426.250 MiB. MKV → MPEG-TS
  is capped at 147,131,071 B per source.
  Even the [fixed-heap native buffer](evidence/2026-12-21T05-27-52-815Z-mpeg-ts-native-buffered.html)
  reached 403.887 MiB. The model service was 284.918 MiB at peak.
  It is not the withheld MP4 replacement and loses AAC startup trim.
  Separate [Linux evidence](evidence/2026-12-21-linux-mkv-seek-aware.html)
  now verifies all 9,512,261,399 bytes against the full independent decode
  reference. Linux active memory passed; cleanup failed (+99.402 MiB vs
  +96 allowed). No release, Windows retest or service exclusion.
  The [single-slot writer repeat](evidence/2026-12-21T01-15-38Z-mkv-transfer-series.html)
  also failed: all three 9.51 GB saves were byte-exact and under the
  active limit, but the third settled at +125.574 MiB. A follow-up
  retired old worker targets on small inputs. Its [large test](evidence/2026-12-21T01-43-19Z-mkv-cooperative-series.html)
  stopped on one missing active reading. The [new Windows original](evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.html)
  passed three saves plus a fresh session under 250/96 MiB. This
  worker then [failed the 5.35 GB Windows repeat](evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
  at 348.184 MiB. The browser model service used 283.582 MiB alone.
  Do not rerun unchanged or move this build to 9.51 GB.
  The separate [Linux scheduled-reader trial](evidence/2026-12-21T03-13-12Z-mkv-scheduled-series.html)
  resolved the missing measurement but confirms a failure: two verified
  9.51 GB saves, then 252.395 MiB at the third. All workers closed.
  Same renderer +63.215 MiB private dirty in 100 ms. No allocator
  attribution or public qualification.
- **B02–B05:** The [H.264 encoder trials](evidence/2026-12-20T21-30-06-833Z-software-avc-comparison.html)
  and [High Profile](evidence/2026-12-21T02-20-13-283Z-software-avc-comparison.html)
  missed the quality threshold. Existing public packet copy, video-only
  encoding and separate audio extraction do not provide a lossless MP4
  of the original. Do not rerun these implementations unchanged.
- **B07–B09:** Hosted functional tests do not cover Windows whole-tree
  memory, native picker interactions, every codec or final release approval.
  The current 405 profiles and 23 shipped Wasm modules exclude raw SVG
  rendering. The independent engine evidence and remaining gaps are in
  T-09 and T-10 of the audit.

## Historical interpretation — 2026-10-28

Newest SVG output completed but was correctly REJECTED for fidelity (0.496146
whole-image/0.111728 worst boundary versus0.99). Structural decoding/alpha passed,
not content correctness or memory acceptance. No promotion. Recursive layer
coordinate bounds and private generic buffer telemetry require correction next;
all original quality/memory/input gates remain unchanged. See latest TESTED entry.

Latest local regression:1960portable PASS122.264s,19same-built-worker/direct-
workerd privacy PASS49.901s; source build40709137070 observed live14:45:45Z.
No compiler/rendering/memory acceptance inferred. Future postprocess recipe's
additional1focused PASS is separate from that full run; public path unchanged.

Latest private SVG finding: real viewport rendering completed only64rows, then
failed native allocation; no valid PNG/fidelity/memory pass. Intermediates still
use original full filter.region. A guarded source-region intersection candidate
and two-fresh-compile recipe now have25focused/lint PASS, not compiler/browser
acceptance. New source build and unchanged96MiB/SSIM0.99/whole-tree250/recovery
gates remain required. Public engine/selector unchanged; whole goal incomplete.

The B02–B09 table below is the October backlog. Older dated entries are
historical, not instructions to replay their completed gates. Keep all Chrome
services, every process and the exact 250 MiB clean-blank formula unchanged.
The user's decision is to continue independent work, not disable the on-device
model service or alter a profile to obtain a passing memory result.

Last all-green full portable checkpoint:1933 PASS at3c5adafb; build/types/lint
PASS. New581-file run:1947PASS/1old-inventoryFAIL, retained honestly. Exact
38-module inventory correction and all changed behavior:15focused PASS1075.2314ms,
lint/types PASS; no redundant full replay or public implementation change.
Final same-built-worker/direct-workerd privacy:19PASS46.020718s at899dffb5,
two owned roots absent and protected original unchanged. This remains a scoped
local headless host check, not Wrangler/CDN or conversion-memory acceptance.
Newer allocation diagnostic atce345071 confirmed a24,000,000-byte failed payload
allocation (site3), not Arc overflow. Still0valid outputs/1failure/2notrun; the
204.46484375MiB diagnostic increase does not qualify a failed/instrumented route.
No unchanged replay. A private incremental PNG strip writer now has7focused
checks; it is NOT connected to the public SVG path. Actual viewport/halo/alpha
fidelity and complete browser recovery/memory/performance gates remain OPEN.
Portable66702's terminal observation was lost (UNVERIFIED); the new-code581-file
regression97613 saves a durable report instead. See
`evidence/2026-10-28-svg-allocation-probe-terminal.json` and
`evidence/2026-10-28-svg-strip-foundation-checkpoint.json`.
Prior private8M exact-pixel/cancel/write-error/retry proof remains scoped history,
not a reason to repeat it. Distinct6M effects FAILED before PNG: native trap in
resvg::filter::get_input; one destructor error now no longer masks the primary
failure. Source/reference hashes match history, zero output and destination
abort observed, but no quality or250MiB acceptance (baselineNULL). Investigate
bitmap ownership/liveness without raising96MiB, shrinking input or weakening
SSIM0.99. Default-Wrangler privacy is held by its pre-browser RAM safety floor;
same19 tests PASS46.835s on the existing direct-workerd exact-built-worker host,
NOT Wrangler/CDN acceptance. Owned scratch removed, protected-original SHA
unchanged. `evidence/2026-10-28-svg-effects-cycle.json` preserves both failures.

Newly closed small storage-error UI proof:
`evidence/2026-10-26T14-16-54.324Z-audio-metadata-fidelity-result.json`:
real browser-origin quota, visible summary, exact diagnostics toggle, same-page
fully validated recovery, 203.015625 MiB, all owned cleanup. This is neither
physical disk/OS-permission proof nor full-file/public qualification.

2026-10-23 scale reporting now has lossless disk journaling with existing bounded
peak tracker,3,000sample RAM tail that never supplies long-run peak, exact gzip
replay before raw removal, and incomplete-data refusal.7,001synthetic records and
29actual Windows Node-tree samples PASS;48focused/TS/lint/fresh original SHA and
owned cleanup PASS. This is not a browser conversion or memory pass. Changed
scale-harness browser execution and365.15625MiB/default-Chrome gate remain open.
`evidence/2026-10-23-lossless-native-journal.json`.

2026-10-22 startup identity increment: blank Chrome155 exact native birth+command
line proves on_device_model.mojom.OnDeviceModelService247.289MiB at180.237s,
10samples. No app/input/conversion;10pins/all4cleanup phases/owned absence pass.
This supports the earlier peak hypothesis without retroactively relabelling its
unknown child.365.15625MiB/default-browser gate remains failed. No flags/prefs,
cached classification, delayed/larger baseline, omitted process or CfT replacement.
Portable CI39738858806/ee5ab3c1454+19PASS is separate from this changed diagnostic.
`evidence/2026-10-22-chromium-startup-model-service.json`.

2026-10-22 current first-volume5de267b: both128+MiB1080p correctness gates PASS;
primary full-tree FAIL365.15625MiB. Actual observer correction proven2247samples,
0missing/failed requests/max28.208ms, all4cleanup phases/42source+browser pins and
owned absence/original SHA PASS. Unknown short-lived249MiB child at browser age
180.356s correlates with older blank-only181.252s burst; purpose not proved.
Next bounded birth-matched metadata capture, no unchanged native build/replay,
process omission, raised baseline or delayed measurement. B03/B06/full54 OPEN.
`evidence/2026-10-22-vpx-first-volume-memory-result.json`.

2026-10-22 B03/B06 first1080p128+MiB conversions both pass independent correctness,
but observer timeout leaves memory incomplete and stage unaccepted.355MiB owned
leftovers removed after exact identity/hash/process audit; teardown now attempts
ordered filesystem cleanup despite observer/pin failures, retaining errors and
guarding live profiles.21focused/TS/lint PASS; one changed diagnostic run pending.
Do not replay closed small repeat/native gates or claim near10GiB/public success.
`evidence/2026-10-22-vpx-first-volume-observer-failure.json`.

2026-10-22 current private JSPI small repeat gate PASS:39checks/36conversions
across3fresh Windows155 sessions,3runs per VP8/VP9 default/control. Worst primary
199.43359375MiB, cleanup48.0859375MiB over loaded idle. Exact per-variant hashes,
33source/browser pins/owned cleanup/privacy pass. B03/B06 remain OPEN for new-
route scaling, final UI/planner/settings/disclosures and broader browser gates;
small repeats are not large-file stress/global memory or speed acceptance.
No unchanged native rebuild, allocator trace or repeat-gate replay needed.
`evidence/2026-10-22-vpx-jspi-repeat-result.json`.

B03/B06 material progress2026-10-22: actual JSPI candidate Windows1559correctness/
control/terminal/recovery +memory10PASS57.5s at190.6953125MiB, prior Asyncify
282.91015625MiB. All6outputs exactly identical;32source/browser pins/privacy/
cleanup PASS. First small-sequence memory failure is corrected for this candidate,
not global B06/public acceptance. Same/fresh-session repeats, new-route scaling,
final UI/planner/settings/disclosure and broader browser gates still OPEN. No
overall speed win proven. Portable changed-runtime CI39710409415 passes1432units
(1skip) and19privacy/offline tests. Do not repeat unchanged native build/traces.
`evidence/2026-10-22-vpx-jspi-browser-result.json`.

2026-10-22 portable CI39707983428/0a5be08 now SUCCESS1426pass/0fail/1skip and
19privacy/offline/static-host tests; native reproduction/qualification unselected.
Subsequent opt-in diagnostic work passes21focused/TS/lint, not another full CI.
Actual Windows original-prefix traces3PASS each isolate concurrent native V8/Wasm
allocation and145lazy/29top-tier events, not exact function bytes or a leak.
Next compare a separately audited JSPI suspension-only core; three-flag link
derivation prepared, no build/benchmark yet. Do not rerun unchanged traces or
mark B03/B06/public acceptance; prior nonperturbed282.91015625MiB failure stands.
`evidence/2026-10-22-vpx-wasm-compilation-diagnosis.json`.

B06 current2790843 manifest-reuse sequence9PASS/1FAIL48.7s: verified1Wasm download,
1compile/7reuses/8manifest checks across actual app replacement, all6outputs
identical,32pins/privacy/cleanup pass. Memory still FAIL282.91015625MiB. Private
candidate not promoted; do not repeat unchanged reuse controls. Next bounded live
allocator trace for first VP9 peak with same preceding VP8 context. Full54/B02-B09
remain OPEN. `evidence/2026-10-21-vpx-manifest-reuse-result.json`.

B06 late periodic observations confirm small observed JS heaps despite325.2578125
MiB full-tree failure. Nine bare memories and nine actual codec factories retire
without comparable growth when codec work is absent. Initial HEAPU8 telemetry error
retained, missing heap length not invented. Next one bounded private static-code
reuse candidate; fresh worker memories/native settings/I/O unchanged.23focused/
TS/lint pass, real browser result pending. No public or full54 acceptance.
`evidence/2026-10-21-vpx-late-realm-and-lifecycle-diagnosis.json`.

B06 repeated-job memory remains OPEN after two explicit controls: bounded exact-
byte validator transport326.91015625MiB and allocation-attachment-off345.63671875MiB
both FAIL despite all9correctness cases/all6outputs passing identically. They do
not resolve renderer growth. Do not rerun these unchanged controls. Next bounded
late-job/in-conversion allocation evidence, then a source-specific correction.
Startup GPU fix/single-case177MiB pass retained, not whole-project acceptance.
`evidence/2026-10-21-vpx-allocation-attachment-off-control.json`.

B03 whole corrected-core9private correctness/control/terminal cases now PASS in
one Windows155 session. B06 accumulated memory still FAIL346.515625MiB, despite
177.0234375MiB paired single-case PASS. GPU fix retained; late renderer growth
requires distinguishing validator numeric-array transport from engine lifecycle.
Changing only bounded exact-byte validation transport next; no smaller fixture,
omitted process, baseline/GC/threshold/quality change. Full54/B02-B09 OPEN.
`evidence/2026-10-21-vpx-coherent-sequence-memory.json`.

B06 first material current-Chrome allocation fix verified:6a8f7ef8 same-input/
settings/output small private VPX case passes177.0234375MiB (was289.40234375MiB).
Software-first real capability query avoids unnecessary GPU initialization while
retaining original hardware-only fallback. Full tree/lower clean blank/250MiB and
all fidelity guards unchanged.2PASS39.4s,28source/browser pins/privacy/cleanup pass.
Not repeat/scaling/all-public/final UI acceptance; B02-B09/full54 remain OPEN.
`evidence/2026-10-21-software-first-capability-memory-result.json`.

B06 actual corrected VPX Windows155 check FAILS289.40234375MiB:534827008B full-tree
peak over231366656B lower stable same-instance blank. B03 original multi-track
correctness passes locally too;27source/browser pins/privacy/cleanup pass. GPU
loaded-phase peak224.72MiB versus82.84MiB blank motivates isolating eager capability
probes before a production fix. Five bounded realm observations are not all-realm
peaks or a substitute metric. Full54/B02-B09 remain OPEN; no public promotion.
`evidence/2026-10-21-vpx-current-windows-memory.json`.

B03 original multi-track correctness PASS:39624811908/4110f722,1PASS/0FAIL12.9s.
All48video timestamps exact; both95AAC packets/raw97280samples/trim1024/audible
96256samples and1ms clocks pass. Chapter start/end.5–1.5/title now pass original2ms
guard. AAC2 duration independently read from physical trun1024ticks, not inferred.
23pins/privacy/cleanup pass. Reused39623553380; no rebuild or unchanged8case repeat.
Not Windows memory/scaling/final UI/AV1/public qualification. B02-B09/full54 OPEN;
current-release whole-tree250MiB failure remains next decisive gate. Exact receipt:
`evidence/2026-10-21-vpx-chapter-end-browser-result.json`.

B03 serialized duration reader and chapter absolute-fragment correction prepared
together; actual2995B native validator reference verifies physical duration without
payload/DTS guessing, fixture removed.27focused/TS/lint pass. Original video wrapper
unchanged; only extra chapter-track mux policy changes. Compile/real multi-track/
2ms chapters/PCM/1ms clocks/memory acceptance pending. Exact proof:
`evidence/2026-10-21-vpx-chapter-end-and-duration-preparation.json`.

B03 timeline39620150626 FAIL8PASS/1FAIL41.1s. Four defaults/controls and four
terminal/recovery cases pass; original multi-track all48video PTS exactly match,
resolving.021→0 shift. Chapter start.5 fixed but end1.5→1.0 still wrong. AAC1 exact
fidelity pass; AAC2 first duration absent even from unedited probe, needs serialized
container proof, not guessed value. Prepare that plus chapter absolute timeline
correction before next changed-core run. `evidence/2026-10-21-vpx-timeline-browser-result.json`.

B03 combined video/chapter timeline native39618541054/d9830fc7 SUCCESS; actual
43source/16artifact/C/MOV/config/ABI/32–96MiB audit PASS. Wasm4652707B/SHAe89d9aa9.
Real browser/quality/timestamps/chapters/raw-duration/recovery still pending;
memory/full54 remain OPEN. `evidence/2026-10-21-vpx-timeline-native-build.json`.

B03 joint source-video/chapter-track timing correction implemented as explicit
private timeline variant. Native PTS preservation and extra-track NOPTS init,
declared MPEG4 timebase1/60000, unchanged quality/threads/I/O/heap.24focused/lint/
Bash syntax pass; compile/real browser/raw-duration/chapter/memory acceptance
pending. `evidence/2026-10-21-vpx-timeline-preparation.json`.

B03 zero-start AAC track now genuinely passes exact95packet hashes/97280raw samples/
1024trim/96256audible samples/1ms clocks in39593795332. Whole case FAILS because
AAC2 first packet duration is unavailable. Independent raw packet duration probe
implemented without weakening original timing helper; actual execution pending.
Next combine native video origin and chapter-track initialization corrections.
Memory/full54 remain OPEN. `evidence/2026-10-21-vpx-zero-start-aac-passed-duration-unavailable.json`.

B03 new-core browser39592729950 FAIL2PASS/1FAIL23.5s: both defaults pass complete
video/AAC sample/trim/timestamp checks; original two-track native refusal resolved
and actual output completes/full-decodes. All-track PCM acceptance stops at output
MOV-origin validator assumption, separately corrected without weakening exact
content/trim/clock guards; focused rerun pending. Actual video.021→0 and chapter
.5→0 remain native defects; chapter edit list lacks500ms gap. B03/B06/full54 stay
OPEN. `evidence/2026-10-21-vpx-exact-aac-browser-result.json`.

B03 actual exact-AAC native build39591655669/b59180ed SUCCESS.43source/16artifact
and actual C/MOV/config/12i32/shared32–96MiB audit PASS; Wasm4652041B/SHA520445ef.
Production-browser content/trim/timestamps/chapters and250MiB/scaling still pending.
Source-to-output video timestamps now required too, not only regular intervals.
No public or full-scope closure. `evidence/2026-10-21-vpx-exact-aac-native-build.json`.

B03 zero-start AAC correction now implemented as a separately audited private
candidate, reusing exact MOV edit-list priming patch without moving zero/positive
packet clocks.12focused/TS/lint/Bash syntax pass; original candidate audit remains
valid. Changed compilation/browser/chapter/memory acceptance pending; no public
promotion. `evidence/2026-10-21-vpx-exact-aac-preparation.json`.

B03 source diagnosis39590445802 SUCCESS identifies exact rejected source layout:
AAC track1 has initial_padding1024 at firstDTS0; track2 starts-21ms. Current private
negative-preroll-only guard cannot handle track1. Next use precise AAC edit-list
priming without clock/content changes, audited/built/tested for this actual core;
existing related MPEG2 patch is guidance, not transferable acceptance. Chapter and
memory remain failures, no public promotion or original-scope reduction. Exact:
`evidence/2026-10-21-vpx-multitrack-source-hosted.json`.

B03 chapter-only diagnosis39589635671/24e45d21 FAILS before output on a distinct
hosted source's AAC priming-layout guard. Chapter trace/assertion not reached;
Windows.5→0 chapter failure remains uncorrected. Both actual source hashes pinned
for native fixture-only inspection, local negative-preroll/skip1024 confirmed on
both tracks. Inspect hosted layout next; do not repeat unchanged browser/build.
`evidence/2026-10-21-vpx-chapter-diagnosis-rejected-source.json`.

B03 bounded recovery gate now PASS:39589025192/4da2ae53,4PASS/0FAIL16.1s. Actual
VP8→MPEG4+Aac output preserves95AAC packet hashes,97280raw PCM samples/hash09950a34
before trim, exact1024leading/0tail and96256audible samples/hash74114f4f. Video full
decode/timing/SSIM.993273 pass. Prior three terminal cases/cleanup pass in sequence.
22source pins verified; no Wasm rebuild, public or memory promotion. B03 chapter
timing and B06 memory remain OPEN, as do B02-B09/full54. Exact immutable proof:
`evidence/2026-10-21-aac-fidelity-browser-recovery.json`.

B03 diagnosis: source-only39587206156 SUCCESS proves the hosted default-decode
hash mismatch is precisely the source's declared1024-sample AAC priming. Exact
96256-sample/hash74114f4f result matches recorded browser MP4. New bounded validator
requires complete raw PCM identity plus exact trim/packet bytes/original1ms clocks;
old mismatch retained, old browser run stays FAIL.10focused/TS/lint pass; changed-
validator recovery browser sequence pending. No production/Wasm/public promotion,
chapter/memory/full54 closure. `evidence/2026-10-21-aac-source-hosted-diagnosis.json`.

B03 terminal increment: hosted39585095646/075fa6d4 completed3PASS/1FAIL, not live.
Codec rejection, pre-cancel and bounded write-failure cleanup pass. Real recovery
conversion completes/full-decodes/preserves video timing and encoded AAC, but
decoded-audio equality fails for its different fixture/validator scope. Cause
unproven; do not weaken equality or call recovery fully qualified. Chapter and
Windows memory failures remain open, along with original54/B02-B09. Reuse passing
evidence and diagnose sample counts/priming metadata rather than rerunning it.
`evidence/2026-10-21-vpx-terminal-hosted-result.json`.

B03 specific progress: four genuine CPU VP8/VP9→MPEG4 default/control browser
cases now pass full decode,SSIM>=.98, exact frame timing and decoded-AAC identity.
B03 still OPEN: chapter-start preservation fails.5→0, terminal/recovery and scaling/
final integration/public gates incomplete. B06 OPEN: five-job+validation whole-tree
observation389.1875MiB exceeds250; smaller Wasm does not prove memory acceptance.
Native compilation succeeded but job39581181533 remains failed for an audit-only
dependency declaration; already compiled bytes independently recovered/verified,
not rebuilt or labelled green. Newest local browser launch denied by RAM guard;
hosted alternative limited to four unexecuted terminal cases. Full54 unchanged.
`evidence/2026-10-21-vpx-specialist-browser-cycle.json`.

B03 newer proof: changed audio-preserving native build39577826452 SUCCESS and
same-input browser decode/AAC packet preservation/full decode/SSIM>=.98 pass, but
strict timing FAILS21.077ms, AAC decoded frames differ94→95, and memory FAILS at
296.12890625MiB. B03/B06 remain OPEN. Source-authenticated delayed-moov/edit-list/
exact-priming and route-specific codec candidate implemented, not yet compiled or
browser accepted. No unchanged failed-core repeat or source/output narrowing.
`evidence/2026-10-21-vpx-preservation-timing-cycle.json` records exact scope/next.

B03 latest: source-specific private VP8/VP9 production dispatch and actual12-vs9
ABI integration implemented. Real Chrome155 VP8→MPEG4 job completes, but independent
stream check FAILS because profile4 drops compatible AAC; whole-tree observation
also FAILS250MiB at290.26171875MiB. Do not narrow the fixture or accept video-only
output as preservation. Six-edit bounded private audio/chapter correction implemented;
changed native compilation and same-input browser validation pending. No public
engine/registry change or full54 closure. Exact proof/cleanup/failures/next gates:
`evidence/2026-10-21-vpx-production-integration-cycle.json`.

This is the current short work queue. The original specification and all 54
requirement rows in `REMAINING_WORK.md` still apply. This file does not declare
them complete, turn missing implementations into unsupported profiles, lower a
threshold, or replace the final requirement-by-requirement audit.

The 405-entry public registry/compact-evidence check passed on 2026-10-20. That
is a consistency result, **not** fresh current-browser certification of every
route. Published and private codecs must stay clearly separate.

Latest B04 increment: explicit production `runMediaRemux` MPEG-2 profile40/runtime
implemented, with accurate phase and strict settings/cleanup, but no public route
or final UI/job integration. Two genuine small outputs validate; both full-tree
diagnostics exceed250MiB (307.29296875/293.52734375). Baseline-window correction
also remains unexecuted. Exact scope/failures/next action in
`evidence/2026-10-20-mpeg2-production-runtime-cycle.json`. B04 remains OPEN; do not
repeat unchanged full/cold or LTO gates or interpret valid output as promotion.

October21 increment: actual catalogue now bounds mounted cards to24 while real
desktop/mobile checks retain all405routes.1343portable units and18privacy/
offline tests pass. Correct8-second windows now executed; native-runtime smoke
still FAILS345.87890625MiB after catalogue navigation. No promotion or memory
optimization claim. Normal job dispatch/staged retirement and memory attribution
remain next; exact scope `evidence/2026-10-21-production-catalogue-integration-cycle.json`.

Next October21 increment: real main-worker MPEG-2 dispatch and app coordinator/
staged retirement are integrated and exercised, replacing the standalone test
worker. Independent small output remains valid; full-tree memory still FAILS
352.19921875MiB. Native/current-copy bounds64/512KiB with one pending write;
codec close precedes saver creation, scratch/current Wasm0 after completion.
This closes backend dispatch/handoff only. Final selector/planner/settings/
preservation, memory attribution/recovery, scaling and promotion remain OPEN.
Local1350portable tests/18privacy-offline tests pass; exact cycle receipt
`evidence/2026-10-21-mpeg2-job-integration-cycle.json`. No unchanged long run repeated.
Fresh hosted39482225002 at80e5711 SUCCESS: clean install, lint/TS/build/npm-test
1349pass/0fail/1skip and18privacy/offline tests35.9s. Receipt
`evidence/2026-10-21-mpeg2-job-hosted-success.json`. Memory failure and B02-B09
stay open; skipped private/conversion/rebuild jobs are not counted passed.

Latest October21 telemetry increment: real typed process/page/worker observations
and acquisition-time phase labels implemented. Full trace348.53515625MiB and
events-only317.01953125/316.171875MiB all FAIL250. GPU/renderer ownership now
observed, but post-measurement light allocator counters do not fully explain GPU
private memory. Not byte-identical-input performance comparisons; no memory fix
or promotion.1354portable tests PASS; exact findings/cleanup/rejected trace-only
approach in `evidence/2026-10-21-chromium-attribution-cycle.json`.

B05 increment: real25-field browser checks confirm Vorbis/Opus→FLAC lose18fields;
four other tested paths preserve all25. Bounded atomic complete-dictionary merge
implemented and native libavutil behavior verified, with private no-Docker build
preparation. Actual changed Wasm/browser/recovery/memory/promotion remain pending;
public engines unchanged. Exact proof/next gates
`evidence/2026-10-21-audio-metadata-candidate-cycle.json`. B05 remains OPEN.

## Ordered blockers and exact exit evidence

Latest B03/B08 increment: VPX39523641019/eb2ea0fe compiles real native CPU VP8/VP9
decoders/parsers; independent38source/13artifact audit verifies unchanged C/
encoder/I/O/thread/32–96MiB heap settings. Private only, no browser decode or
promotion yet; AV1 remains missing. Exact receipt
`evidence/2026-10-21-vpx-decoder-native-cycle.json`. Changed-runtime browser run
39522918843 has957PASS/5FAIL; all five failures recovered by exact eight-case
39524846673/a038dec0 PASS16.7s with stronger terminal polling/exact notice locator
and unchanged validators. No production source changes; not one fresh962-pass
run. Receipt `evidence/2026-10-21-media-focused-recovery-cycle.json`. All original
memory/native-video/audio/compatibility/security/full-scope blockers remain OPEN.

Corrected B08 hosted39522350948/ec9fb51 SUCCESS: clean npm-ci/lint/TS/build,
1367pass/0fail/1original-fixture skip and all19privacy/offline/production-host
checks38.2s. Exact failure/correction/source/cleanup proof:
`evidence/2026-10-21-framework-security-hosted-cycle.json`. Remaining28advisories,
five changed-runtime conversion suites, native/current-memory/full release gates
keep B08 and other blockers OPEN. Do not repeat these unchanged successful gates.

B08 targeted increment: Next16.4.2/React19.2.8 removes critical framework
advisory groups; fresh audit32→28 (0critical/21high/6moderate/1low). Server image
optimizer removed, host submission methods refused without body reads. Focused
policy/safety/history8PASS/TS/lint; full new hosted qualification pending. Local
RAM-guard launch-chain mistake stopped/recorded; Windows guard now in setup and
scratch identity-owned. Exact remaining packages, npm lock-save failure and
historical-source correction: `SECURITY_REVIEW.md`. B08 stays OPEN.

Latest B05 qualification: completed no-Docker Wasm build39517752087 audited
(40source/12artifact pins, exactly three C edits, unchanged32/96MiB Wasm limits).
All six same-input actual browser cases preserve25/25 tags and fully decode,
including both previously failing FLAC destinations. Private text-field fix
verified; public engines unchanged. Six-context whole-tree memory FAILS
580.828125MiB/250, all unknown descendants counted; no causal allocation or
speedup claim. Disposable media/profiles removed, stock generated assets
restored, owned roots absent. Exact proof/next gates:
`evidence/2026-10-21-audio-metadata-browser-cycle.json`. B05/B06 stay OPEN;
do not repeat the unchanged build, stock loss tests or six-context memory control.

| ID | Work to close | Evidence required to close it |
| --- | --- | --- |
| B01 | CLOSED — reproducible portable/private test contract freshly verified. | Hosted39476719118/a83c3a7 SUCCESS: npm-ci, inventory, lint, TS, build, literal npm-test1342pass/0fail/1existing untracked-original skip and18privacy/offline browser tests45.5s. All235prior hosted root units portable;611files partition449portable/162explicit prerequisite-bound qualification, complete union runnable. Local1343pass/0skip includes protected-original inspection. Exact proof `evidence/2026-10-21-production-catalogue-hosted-success.json`. Separate conversion suites/private qualifications/rebuilds were not selected or counted passed. Older962browser results are historical after current UI/runtime edits; this does not close B02-B09/full project. |
| B02 | Account for fresh H.264, AV1, MPEG-2 and legally conditional HEVC video output. | For each codec: implement a real published bounded route and pass all original promotion gates, or retain a defensible exact technical/legal/quality/memory unsupported decision after genuine investigation. Source decoding, packet copy, image AVIF encoding, a native build or private short fixture is not fresh video-output acceptance. |
| B03 | Account for source AV1/VP8/VP9 genuine decode/re-encode coverage. | The published media manifest currently contains none of those software decoders. Implement suitable bounded routes/fallbacks, or investigate and document exact unsupported profiles. Existing WebM/IVF stream-copy paths remain valid but do not close decode coverage. |
| B04 | Finish qualification and real integration of the private MPEG-2 route. | Matching native cold-repeat gate remains CLOSED: `evidence/2026-10-20-jspi-cold-repeat-independent-analysis.json`. Actual production form controls/default+requested outputs CLOSED at247.5625MiB (`evidence/2026-10-24T02-59-51.108Z-mpeg2-controls-result.json`); actual two-file Convert-button batch CLOSED at244.93359375MiB (`evidence/2026-10-24T06-18-35.419Z-mpeg2-ui-batch-result.json`). Do not replay them unchanged. Injected quota/permission rollback and both validated retries have functional proof, but their aggregate06-11-09.036Z report remains FAILED its visual guard, not an acceptance pass. Current production full-original gate remains open: unprofiled08-14-29.695Z failed301.6640625MiB with0completed outputs; later native-profiled attempts are diagnostic, not acceptance. Remaining: full-original memory/completion, reload and broader failure/preservation/browser coverage, new-route >4GB/near10GB scaling and promotion. Earlier352MiB integration failure is historical, not today's unimplemented-controls checklist. |
| B05 | Finish representable audio metadata/artwork coverage (M-08). | Reuse the already closed private25-tag/separate-repeat/exact PNG-JPEG/independent-PCM small matrices and MP3 payload-cancel/write-error/recovery evidence; AIFF author-alias/ID3 small cases are not missing tests. MP3 unity-gain candidate still fails0.999 float-peak cases; level2-search candidate was measured worse and rejected, not a fix. No blind knob sweep, attenuation or threshold relaxation. Browser-origin quota plus same-page metadata/PCM recovery and changed friendly-error UI are closed by10-20-39.819Z and14-16-54.324Z. Remaining: clipping remedy, applicable large/repeat/default-Chrome memory gates, broader preservation/disclosures and public integration. Small private passes do not promote a route; physical disk/OS permission remain distinct. See `PROJECT_CLOSEOUT.md` and retained individual reports. |
| B06 | Close current-release whole-tree memory and telemetry coverage (P-06/A-09). | Private JSPI VPX small repeats remain CLOSED36conversions/3fresh Windows155 sessions, worst199.43359375MiB. First1080p128+MiB stage still FAILS365.15625MiB with complete2247sample observation. Blank-page birth proof identifies a matching247.289MiB OnDeviceModelService burst, but does not retroactively identify the original conversion child or authorize exclusions. Lossless journaling is implemented and has actual production-browser readback evidence, including911valid/0missing rows in unprofiled MPEG-2 original08-14-29.695Z; that run still FAILS301.6640625MiB with0outputs and no new AI child. Do not describe browser journal execution as missing, or assign every peak to the startup service. Remaining: original/integrated-engine/new-route scaling and flat whole-tree memory, exact realm/recovery/release coverage. Keep all services/processes, original baseline/formula/null handling and250MiB; no delayed measurement or exclusions. |
| B07 | Close release browser/capability and interaction coverage. | Verify the final app on installed/practically testable Chrome, Edge, Brave and Opera; explicitly record unavailable variants/features. Recheck changed controls, direct destination, cancel/fail/reload/batch/storage flows headlessly with actual outputs and logs. Preserve historical headed evidence but do not relabel headless evidence as headed; the user's current headless-only instruction applies. |
| B08 | Run final coherent build/security/registry/reproducibility gates. | Current build/TypeScript/lint and1933 portable PASS at3c5adafb; same19 privacy/offline tests PASS46.835s on explicit direct-workerd exact-built-worker host. Default Wrangler verification HELD before Chrome by unchanged2GiB floor, not a pass. Earlier PUT500/bootstrap404 failures remain history. Retained2026-10-28 audit:0high/3moderate groups (@vercel/og, satori, vinext), NOT security closure; `evidence/2026-10-28-image-size-patch-verification.json`. Private source/processed byte repeats and8M exact/cancel/write/retry proof remain scoped valid evidence. New6M effects FAILS native get_input before PNG; primary trap preserved despite failed destructor, exact independent source/reference hashes retained. Overall memory baselineNULL, no public promotion. Remaining: source-level allocation investigation/fidelity, full-tree/direct memory, effects/OOM/cleanup-stability, public SVG explicit maximum/source-command alignment and all final original-scope security/reproduction/browser/registry/release gates. No unchanged failing binary replay, heap increase, Docker or relaxed constraints. |
| B09 | Finish full original-scope acceptance audit and handoff. | Reconcile all 54 requirement rows and every original named deliverable/format/command/constraint against authoritative current evidence. No undocumented missing/partial item. Unsupported entries need a genuine recorded reason and must stay out of public selection. README, registry, UI, tests and reports must agree. Verify protected-original size/SHA, no disposable converted copies, final commit and pushed remote; provide exact coverage, limits, memory and measured performance, without a global “fastest” claim. |

These are nine workstreams, not nine equally sized tasks or a completion
percentage. B02/B03 contain real missing capability/feasibility work. Successful
completion of the live test alone cannot close this project.

## Facts verified during this closeout pass

- `node scripts/audit-public-evidence.mjs --manifest-only`: 405 public passed
  profiles, 405 compact entries, zero pending/nonpassing public profiles, zero PDF.
- `tests/media-output-encoder-inventory.test.mjs` rechecks the actual published
  manifest and native wrapper: selectable output encoders are VP8, VP9, MPEG-4
  Part 2 and Theora. The four fresh output gaps and three software decoder gaps
  above remain real in the **published** media engine. Private work is not erased
  or represented as published.
- Controlled missing-private-work probe: all four actual tests in
  `tests/lto-browser-control.test.mjs` fail when their untracked private artifacts
  are unavailable. Real files/tests were not removed or changed. This proves a
  default-suite prerequisite problem, not an executed hosted/Linux CI failure.
  See `evidence/2026-10-20-private-artifact-portability.json`.
- The CI workflow calls `npm test`, and `test:unit` currently selects
  `tests/*.test.mjs`, including those tests. The latest hosted CI result inspected
  is from October 7, not the current code. Therefore current-commit CI is open.
- Actual isolated tracked checkout5c4946c: build passes;596unit files/1770cases/
  1564pass/204fail/2skip. Per-file inventory and causes:
  `evidence/2026-10-20-unit-portability-triage.json`. Worker lifecycle omission
  fixed and three dependency-resolution tests corrected;33focused tests pass.
  Default suite still unchanged/failing on private/historical qualification
  prerequisites. Both owned temporary checkout attempts removed. This is local
  Windows/ancestor-dependency evidence, not hosted Linux or npm-ci acceptance.
- The reproducibility manifest currently covers **12** published engine
  directories. That inventory check is not an actual 12-engine rebuild result.
  Seven paths under `app/`, `lib/` and `workers/` differ from the inspected hosted
  CI commit; no `public/` paths differ. Reconcile source and engine evidence
  explicitly rather than treating an old “all 11” description as current proof.
- The independent cold run is terminal and independently audited. Exact source,
  native/content/memory/repeat results are sealed in
  `evidence/2026-10-20-jspi-cold-repeat-independent-analysis.json`; final cleanup
  in `evidence/2026-10-20-jspi-cold-repeat-cycle.json`. No conversion is live.

## Work discipline and stop conditions

1. The long test's868 executed source pins are archived and independently sealed.
   Preserve those historical bytes/evidence; new release work may now change
   current sources, but must identify which acceptance evidence it invalidates.
   Changing only CI to hide a broken default command would not close B01.
2. Never duplicate a specific owned run after an observation timeout.
   Use estimated-completion interruptible sleeps, not repeated model polling.
3. Do not start another codec optimization without a concrete bottleneck,
   defined identical-input/settings comparison, and original acceptance gates.
   Record accepted/rejected candidates. Decoder-library LTO is rejected for the
   tested workload and must not be repeated unchanged.
4. Optimization ends at the best **measured conforming** implementation for the
   declared profile after its justified comparisons. This is not proof of a
   mathematically fastest possible converter. Missing required capabilities
   still need B02/B03 closure; convenience is not an unsupported reason.
5. Reuse hash-matched valid evidence. Repeat expensive tests only for a named
   uncovered gate, material behavior change, regression or unresolved failure.
6. A blocker closes only when its evidence is inspected. No change of status
   merely because the work is slow, a native build succeeded, or tests are green
   for a smaller/different route. This checklist itself closes no capability.
