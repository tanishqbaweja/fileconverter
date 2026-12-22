# Current project checkpoint

Updated 2026-12-22 UTC. Read this first after resuming; then follow the cited receipts.
This is a navigation/checkpoint document, not a replacement for the complete
specification or [requirement audit](REMAINING_WORK.md). The goal is NOT complete.

## Chaptered 5 GB trial · awaiting host memory

New raw [chapter guard](lib/mkv-avc-chapters.ts) in the private worker;
the earlier browser receipts predate it. [Node size truncation](evidence/2026-12-22T12-24-03-394Z-avc-chapters.json)
and [title-less generator](evidence/2026-12-22T12-27-35-943Z-avc-chapters.json) failed before Chrome. Both
causes corrected. [Host check](evidence/2026-12-22T12-30-25-554Z-avc-chapters.json) stopped before regeneration.
The [corrected source](evidence/2026-12-22T12-33-08-393Z-avc-chapters.json) was verified (5,415,524,726 B)
but the monitor timed out at Chrome startup. No browser output;
[scratch removed](evidence/2026-12-22-chapter-scale-startup-cleanup.json). The monitor now compiles
before generation. Its startup pilot passed, but the next host check
reported only 698 MiB of virtual memory. Use the normal 2 GiB physical
AND virtual check and 24 GiB disk space.
Resume with `node --import ./scripts/lib/hidden-unit-subprocesses.mjs --import ./scripts/lib/reliable-readonly-preflight.mjs scripts/check-mkv-publication-hold.mjs --avc-chapters-scale`.
No valid large-file result yet. The test uses a chaptered synthetic
1,103 s MKV and the pinned pair of private engine archives from
run 50991108960. Rebuild and verify both if expired. Do not substitute
the two failed preflight sources or the chapterless public evidence.

## Private H.264/AAC MKV → MP4 chapter writer · 163 MB repeat and recovery passed

[Three saves](evidence/2026-12-22T06-46-13-747Z-avc-chapters-summary.html) ·
[Fresh Chrome, two interruptions and recovery](evidence/2026-12-22T06-49-54-978Z-avc-chapters-summary.html).
All six MP4 files identical. 255 exact chapter samples, full-tree
peak +130.898 MiB; 513 valid active readings and no gaps. Replay with
`node scripts/report-avc-chapters.mjs --check`. No rerun needed.
Before release, validate the new raw chapter guard in Chrome, verify the chaptered
multi-GB path separately and check the public package/disclosures.

[Four direct-handle jobs](evidence/2026-12-22T06-37-43-621Z-avc-chapters.json) in headless Chrome. Chapter
titles and both ends retained, dual AAC trims and decoded content match,
peak +160.793 MiB. No public change. Replay with
`node --test tests/avc-chapter-preview.test.mjs`. The stress controls
above also check raw chapter samples and Unicode title boundaries.
Do not treat the existing 5 GB release without
chapters as evidence for this candidate.

## Chrome .113 update · model service still active

[Normal blank page](evidence/2026-12-22T06-21-38-827Z-normal-blank-large-child.json) with no site, worker or file.
Full-tree increase +234.938 MiB, below 250 on this occasion. The
259 MiB model service was included. No conversion was run, and the
service responsible for earlier large-job failures is still present.
No timing workaround, replacement baseline or release decision.

## WebM VP9/Opus → MP4 · private, not accepted

[Full results](TESTED.md) · [browser receipt](evidence/2026-12-22T06-17-37-073Z-webm-vp9-mp4.json).
The superframe and end-trim fixes worked. Exact PCM did not: the two
native source decodes vary by CPU features (22 samples). The ALAC result
matches only the scalar decode. Do not substitute the scalar oracle or
rerun unchanged. Replay with `node scripts/report-webm-vp9-mp4.mjs`.
No change to the public profiles or the separate large MKV gates.

## HEVC MKV → MP4 · ordinary destination picker, still withheld

[Original](evidence/2026-12-21T18-10-44-356Z-mp4-hevc-picked-original-summary.html) passed, [5.35 GB](evidence/2026-12-21T18-13-21-519Z-mp4-hevc-picked-5gb-summary.html)
stopped on the first recovery save. The new private package uses one
handle, the actual MP4 engine and no test URL. All conversion workers
retired; file usage returned to zero. Peak +304.813 MiB including Chrome
model service. No memory exclusions. [Public selector](evidence/2026-12-21T18-20-53-957Z-mkv-publication-ui.json)
verified the updated warning and absence of both HEVC copy implementations.
Keep the hold. No repeat unless the measured cause changes; do not pursue
additional buffer variants. Both ordinary and test-directory recovery fail.
Replay with `node scripts/report-hevc-picked-file.mjs --check`.

## Full HEVC MKV → MP4 · reject larger native AVIO

[Measured comparison](evidence/2026-12-21T17-54-36-265Z-mkv-hevc-mp4-packed-native-pair-summary.html) · [two CPU builds](evidence/2026-12-21-hevc-native-output-ci.json).
On the complete 2,958,573,265-byte original, taking the native output
buffer to 1 MiB reduced callbacks, but both orders lost on wall-clock
engine time. The 256 KiB control uses the same single 1 MiB destination
slot. No public change. Do not repeat native output sizing, input sizing,
split-bank writes or AVC grouping. Neither driver nor model-service
behavior can be inferred from callback counts. The 5.35 GB and 10 GB
holds below still apply.

## H.264 ordinary rate · grouped writes rejected at 5.42 GB

[Grouped writes](evidence/2026-12-21T17-18-14-719Z-mkv-avc-mp4-packed-comparison.html) cut median paired engine time by 49.81% on the
163 MB control, but [the large-file test](evidence/2026-12-21T17-25-32-929Z-mkv-avc-mp4-grouped-scale.html) took 112.395 s
median vs 95.311 s for the 256 KiB writer in the reference session.
Three saves and both late interruptions passed. Rejected for speed;
private code retired, public writer and limits unchanged. Do not repeat
this approach at 10 GB. The earlier full-tree memory failure stands.

## H.264 high-rate MP4 · production route passed

[Release](evidence/2026-12-21T16-51-32-452Z-avc-wide-release.html) · [Public picker and offline conversion](evidence/2026-12-21T16-47-15-921Z-mkv-avc-mp4.json) · [Source rebuild](evidence/2026-12-21-avc-wide-ci.json).
Detected high-rate H.264 MKVs now get the separate 5 MB timing probe
for MP4 only, through **5,388,722,601 bytes**. Ordinary H.264 keeps its
2 MiB probe and 5,420,421,371 B ceiling. Single loader, one Wasm selected
per file. Three correct full release saves, two late interruptions, zero
lost samples. Active peak +173.781 MiB, between jobs +344.516 MiB.
No HEVC, 10 GB, headed or speed claim. Do not regenerate these files.
Replay without media: `node scripts/report-avc-wide-release.mjs --check`.

[Hosted release checks](evidence/2026-12-21-avc-wide-release-ci.json) on
d6b95ffa: 3,617 portable passes, four skips; 5/5 browser planner,
25/25 network privacy, offline and hosting. All 117 staged engine
files/24 Wasm matched. No fresh private qualification suite implied.

### Earlier private qualification

[Same-tab series](evidence/2026-12-21T16-08-46-352Z-avc-wide.html) · [Fresh session and recovery](evidence/2026-12-21T16-22-50-243Z-avc-wide-recovery.html) · [Two-GOP control](evidence/2026-12-21T16-04-44-915Z-mkv-avc-mp4.json).
The actual failed 5,388,722,601 B input now produced six verified
5,389,027,555 B MP4s, including both recoveries after 4 GiB. Peak
**+180.914 MiB active**, +366.453 outside jobs. This is H.264/AAC
packet copy, not a transcode or the separate HEVC issue. The new path
was originally available with a localhost test flag. The packaged
worker above now makes the choice from the inspected file.

Replay without generating any media: `node scripts/report-avc-wide.mjs --check`
and `node scripts/report-avc-wide-recovery.mjs --check`.

## MP4 → IVF · 406 public profiles

[Public picker](evidence/2026-12-21T15-39-09-241Z-mp4-ivf-picker.json) · [VP9](evidence/2026-12-21T15-16-51-434Z-mp4-to-ivf-stress.html) · [AV1](evidence/2026-12-21T15-24-15-224Z-mp4-to-ivf-stress.html).
Video-only extraction, not a transcode. First track VP9 up to 170,007,911 B
or AV1 up to 148,917,852 B. Six full verified saves per codec in two
sessions, plus cancel and write rejection. Maximum full-tree deltas:
+195.430 and +221.785 MiB respectively. Directory adapter, no native dialog.

The larger **HEVC/AAC MKV → MP4** writer is still private. [5.35 GB
recovery](evidence/2026-12-21T14-46-03-363Z-mkv-hevc-mp4-packed-5gb-series-summary.html)
reached +292.219 MiB including Chrome's model service. [Larger reads](evidence/2026-12-21T15-01-21-729Z-mkv-hevc-mp4-packed-input-pair-summary.html)
were slower. [Overlapping packing and file writes](evidence/2026-12-21T15-52-36-100Z-mkv-hevc-mp4-packed-writer-pair-summary.html)
was also slower in **both** orders on the full original. Keep the 256 KiB
reader, one local packed slot and the unchanged process-tree rule.
Do not repeat these trials unchanged. The H.264 result below does not
apply to HEVC. No Colab VM is required for the Windows memory gate.

## H.264 MKV → MP4 · 5.42 GB public production range passed

[Graph](evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4-scale.html) · [public evidence](evidence/2026-12-21T12-57-38-565Z-mkv-to-mp4-avc-stress.json)
· [picker](evidence/2026-12-21T12-55-05-693Z-mkv-publication-ui.json). No exact-size exception.
5,420,421,371 B per file, excluding high-rate openings detected above
the previous limit. Three identical saves, cancel and write rejection
after 4 GiB, automatic cleanup. +177.164 MiB worst active, +348.949
MiB between jobs. No HEVC, 10 GB, native dialog or transcoding claim.
The unchanged 10 GB run must not be retried. For another memory
experiment require a concrete change to the writer or the browser.
Replay `node --test tests/mkv-avc-slot-recovery.test.mjs`.

[Hosted checks](evidence/2026-12-21-avc-range-ci.json): five public/test-adapter planner
checks at cdf31c3c. After addressing the 11 failed portable assertions,
249d1ef6 passed the production build, TypeScript, lint, 3,591 portable
tests (4 skipped), all 25 privacy/offline/hosting checks, public evidence,
the memory audit and 115-file package comparison. No application change
between these commits. Not the full browser matrix or a headed test.

## 10.055 GB H.264 trial · stopped at the 250 MiB limit

[Graph and failure](evidence/2026-12-21T12-36-57-240Z-mkv-avc-mp4-scale.html) · [raw receipt](evidence/2026-12-21T12-36-57-240Z-mkv-avc-mp4.json).
Same settings as 5.42 GB, longer input. First conversion crossed
+253.863 MiB; peak +416.512 MiB through safe cancellation including
270.656 MiB for Chrome's model service. No completed MP4. All
8,170,373,801 B discarded and all scratch removed. No missing
readings. Do not rerun unchanged, time jobs around Chrome, omit a
process, or raise the limit. Replay `tests/mkv-avc-slot-scale.test.mjs`.
The smaller production range subsequently passed. The 10 GB, HEVC and
high-rate failures stand separately.

## 5.42 GB clean browser and both late recoveries passed

[Graph and attempts](evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4-scale.html) · [trace summary](evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4-scale.json).
Headless local Chrome 159.0.8154.110. Fresh save, cancel beyond 4 GiB,
save, reject beyond 4 GiB, save in the same tab. All three outputs
matched the earlier decoded MP4. No leftover data. All five workers
exited, 9,129 active samples, +168.047 MiB peak, all 28 process births
absent at cleanup. Separate +337.934 MiB whole-session peak between
jobs. Earlier failed receipt below stands. Replay with
`node --test tests/mkv-avc-slot-recovery.test.mjs`.
The larger test is recorded above.

## Earlier 5.42 GB exact-size trial · automatic cleanup failure retained

[Graph and runs](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-scale.html) · [cleanup receipt](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-cleanup.json)
· [targeted CI](evidence/2026-12-21-avc-slot-ci.json). Private exact-size test
using the shipped engine and 256 KiB slot. Three identical 5,420,812,642 B
MP4s in one headless Windows Chrome. Worst active +168.844 MiB; Chrome
model service started between saves, session peak +359.996 MiB. The
original run failed its post-close census length check. Replayed all
11,329 readings, verified process exit, removed scratch. Preserve the
failure. Replay with `node --test tests/mkv-avc-slot-scale.test.mjs`.
407 focused passes. The clean browser, late cancellation, write rejection
and production admission checks are now recorded above. This earlier
trial alone does not prove release acceptance, high-rate support or HEVC.

## H.264 MKV → MP4 · reusable output buffer enabled

[Four matched pairs](evidence/2026-12-21T11-27-01-533Z-mkv-avc-mp4-write-pair.html) ·
[Production repeat and recovery](evidence/2026-12-21T11-35-50-987Z-mkv-to-mp4-avc-stress.html) ·
[Timing](evidence/2026-12-21T11-34-01-592Z-mkv-avc-mp4.json).
One converter worker, one 256 KiB output slot, reads can overlap
one pending write. Median paired engine time down 8.02%, three of
four wins; fourth pair slower by 23.74%. Same input limit and 32 MiB
heap. Six exact production saves plus two interruptions, +141.375
MiB peak, +19.375 MiB maximum cleanup, 283 active samples. No change
to the 5.39 GB high-rate candidate or local HEVC service failure.
Replay with `node --test tests/mkv-avc-slot.test.mjs`; no new copy
of the original or repeated comparison needed.

## MKV timing preflight · public picker updated

[Production picker](evidence/2026-12-21T11-20-10-253Z-mkv-avc-mp4.json). A detected large
H.264 opening now pauses the automatic choice, including batches.
Explicit copy remains possible. The actual rejection retains technical
details; switching back to a normal input clears the warning, error and
destination. 367 focused checks, build, TypeScript, affected lint and
405-profile evidence audit passed. No new writer, size limit or service
exception. Replay `node --test tests/mkv-avc-startup-warning.test.mjs`.

## H.264 MKV → MP4 · first 5.39 GB save verified; repeat blocked

[Results](evidence/2026-12-21T11-05-38-048Z-mkv-avc-mp4-scale.html) · [JSON](evidence/2026-12-21T11-05-38-048Z-mkv-avc-mp4-scale.json) · [Original failure](evidence/2026-12-21T10-53-55-483Z-mkv-avc-mp4-scale.html).
The private 5,000,000-byte probe fixed a reproducible high-rate
startup failure. 5,388,722,601 B to 5,389,027,555 B, engine 69.281 s,
+161.066 MiB, full independent packet and decode checks. The second
save stopped at +322.102 MiB through the stop request. Same local
on-device model service as the HEVC blocker, confirmed by process
birth. Keep the public engine and cap. No identical trial, service
exclusion, or timing workaround. Replay the comparison with
`node --test tests/mkv-avc-scale.test.mjs`. The early timestamp
failure is separate from the service peak; the control failed even
at 33.9 MB. Review the timing limitation before changing the selector.

## H.264 MKV → MP4 with AAC · 405 public profiles

[Release and recovery](evidence/2026-12-21T10-37-40-091Z-mkv-to-mp4-avc-stress.html)
· [Selector](evidence/2026-12-21T10-43-35-787Z-mkv-publication-ui.json)
· [CPU builds](evidence/2026-12-21-mkv-avc-mp4-build.json).
The browser now defaults to direct H.264 MP4 stream copy when every
selected MKV has compatible audio and is at most 163,327,853 B.
HEVC is still withheld. The unchanged original was inspected only.
Six matching release saves, two fault cases, peak +155.648 MiB.
Replay: `node scripts/report-mkv-avc-mp4.mjs --check`. Older 404/403
counts and broader MP4 holds below are historical.

## MKV audio-track details

[Chrome dual-track control](evidence/2026-12-21T10-11-26-415Z-mp4-picker-dual.json): MOV and 3GP
previewed each AAC track's language, rate and startup trim. In the
private MP4 picker the 6.05 MB HEVC control preserved both AAC
tracks, default flags, languages, all decoded and compressed hashes
and both edits. No change to the local large-file hold. Recheck
without media with `node --test tests/mkv-dual-track.test.mjs`.

## MKV reader and build decision

[Separate reader](evidence/2026-12-21T09-58-55-820Z-mkv-io-reader-worker.json)
lost both matched Chrome I/O comparisons. Retain the minimum BYOB
reader. Do not run this separate worker on the original or scaled
files. [Fresh hosted rebuild](evidence/2026-12-21-mkv-engine-rebuild.json)
at e96647d6 reproduced all ten artifacts and the private package,
not a new video save. The local service overage still holds.

## 3GP video extraction · 404 public profiles

[3GP → raw M4V](evidence/2026-12-21T09-37-03-496Z-3gp-to-m4v-stress.html) now extracts MPEG-4 Part 2
video. The browser restores missing decoder configuration for ISO
mp4v sources without copying the entire input. Three repeats, one
fresh save and two interruption recoveries passed, peak +186.527 MiB.
The 173 MB test is not multi-GB evidence. Do not repeat it unchanged.
Replay: `node scripts/report-mobile-m4v.mjs --check`. Keep the
separate HEVC MKV → MP4 hold and all other existing limits in place.

## Privacy • static requests on controlled pages

[Listener and offline media](evidence/2026-12-21T09-05-44-737Z-media-egress.json) ·
[Private picker](evidence/2026-12-21T09-09-35-151Z-mp4-picker-privacy.json).
Chrome 159 on Windows blocked all nine synthetic fetch attempts plus a
beacon on a controlled page; no intercepting Playwright route on those
listeners. Confirmed regular HEAD, exact cached paths, two valid MKVs and
a real TS conversion after server shutdown. The private synthetic MKV
picker separately had 15 expected reads, no unexpected attempts, 8 valid
cache keys. Original not touched. The two POSTs blocked in an earlier run
remain unattributed. Do not use the new controls to relabel that failure.
Replay: `node --test tests/static-worker-assets.test.mjs tests/media-chapter-evidence.test.mjs`.
[Hosted verification](evidence/2026-12-21-controlled-network-ci.json) passed on 95597bb1:
25/25 browser checks, public-evidence and release Wasm audits, SVG
package exclusion and owned cleanup. No rerun of these checks is
needed on that revision.

## MKV audio extraction • 2,958,573,265-byte original

[Measurements and failed controls](evidence/2026-12-21-mkv-audio-copy.html)
· [test details](TESTED.md#mkv-audio-copy-and-startup-trim)
· [offline receipt](evidence/2026-12-21T06-24-24-655Z-mkv-aac-offline.json)
· [CPU rebuild](https://github.com/tanishqbaweja/fileconverter/actions/runs/50742704016).
Replay with `node scripts/report-mkv-audio-copy.mjs --check`.

Raw AAC and M4A each passed three consecutive saves, a clean session
and two interruption recoveries in headless Chrome. Raw AAC now shows
the missing trim and offers M4A for compatible inputs. Keep the
general engine for large M4A and use bounded grouped writes for
raw AAC. Do not repeat the failed general/cache two-track variants.
This is audio extraction only. Full-size MKV video holds remain.

## MKV → MPEG-TS • faster direct writer, unchanged tested maximum

**Native flush experiment closed.** The [24 MiB private candidate](evidence/2026-12-21T05-27-52-815Z-mpeg-ts-native-buffered.html)
delivered 9,978 full 256 KiB writes for 2.62 GB of partial output.
Chrome reached +403.887 MiB including the on-device model process.
No successful speed, fidelity, or size claim. Do not retry the packet
pair or the same service-timed variants. The public ceiling is unchanged.
Replay: `node scripts/report-transport-census.mjs --check --buffered`.

[Full input and interruption comparison](evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats-comparison.html) ·
[Evidence replay](scripts/report-mkv-transport.mjs).
One verified 3.134 GB transport stream in 119.652 s, 182.035 MiB,
9.547 MiB after cleanup. All HEVC and AAC compressed payloads matched.
The source's AAC skip is not representable. Two separate sessions
lost a whole-tree sample; **no three-save acceptance**. The picker,
catalogue and worker now enforce the 147,131,071 B limit per MKV.
Do not repeat full saves on this setup or disable Chrome services.
The [50 ms Windows census](evidence/2026-12-21T05-05-42-285Z-windows-memory-census.json)
resolved the measurement gap in a new private trial. That
[full-source run](evidence/2026-12-21T05-09-53-140Z-mpeg-ts-census.html) **failed at
426.250 MiB**. Chrome's on-device model process alone was 285.746 MiB
at peak. The 2.32 GB partial output was removed. No missing readings
or evidence for lifting the limit. Reproduce the two reports with
`node scripts/report-mkv-transport.mjs --check` and
`node scripts/report-transport-census.mjs --check`.

## Chapter-aware container copy

[Nine saves in three fresh sessions](TESTED.md#chapter-aware-container-copy)
verified the MP4 chapter warnings and optional MKV switch on small H.264/AAC
fixtures. Six MKVs preserved the titles and times. Three MPEG-TS saves
worked offline with an explicit exclusion. Static Wasm delivery no longer
queues an unread cloned response while caching. The largest observed
increment was 202.551 MiB. No route or size ceiling changed.
The [hosted checks](evidence/2026-12-21-media-chapters-ci.json) recorded 3,457
portable passes, four skips and 25/25 browser passes after correcting
four stale expected header sizes. Only the test and ledger changed.

## Large MKV → MP4 • new output worker, still private

**Local picked-file flow passed on the original.**
[Chart](evidence/2026-12-21T08-45-58-198Z-mkv-mp4-picker.html) · [Receipt](evidence/2026-12-21T08-45-58-198Z-mkv-mp4-picker.json) · [Public selector](evidence/2026-12-21T08-49-14-056Z-mkv-publication-ui.json).
Windows Chrome 159.0.8154.110, no test bridge. Cancelled the picker
and selected a destination on retry. The OS dialog was substituted;
both writes used real file handles. Verified a small output first,
then the entire 2,962,151,594 B MP4 from the protected original in
64.202 s, +183.441 MiB, +5.977 after cleanup. Both matching hashes
and the earlier failed controls are pinned. No public promotion.
Replay with `node scripts/report-mkv-picker.mjs --check`.
Don't repeat this baseline. The two blocked POSTs from the first
control remain unattributed, and the 5.35 GB local hold still applies.

**Matched hosted Windows 5.35 and 9.51 GB: 8/8 passed.**
[Scaling and time series](evidence/2026-12-21T08-07-36Z-windows-mkv-near10gb.html) ·
[Windows 5.35](evidence/2026-12-21T07-56-21Z-windows-mkv-5gb.html) · [9.51 GB measurements](evidence/2026-12-21T08-07-36Z-windows-mkv-near10gb.json).
Same Chrome 159.0.8154.59, page, converter worker, file worker and
50 ms monitor binaries across two CPU hosts. Three saves in one tab
and one fresh Chrome per size; 7,757/7,757 active readings.
9.51 GB peak +161.609 MiB; second save covered the local service
event's time, but not its observed memory spike. No cross-machine
claim. Both series use a real browser storage handle via the headless
adapter. No external picker or headed proof. Run
`node scripts/report-windows-mkv-scale.mjs --check --near`.
Do not repeat either series unchanged. The local normal-service
failure remains binding. Do not publish the timestamp-defective
shipping binary using the private worker results.

**Separate Windows 2025 CPU host:** [5.35 GB passed 3+1](evidence/2026-12-21T07-56-21Z-windows-mkv-5gb.html)
on Chrome 159.0.8154.59, under the same 250 MiB complete-tree
private-byte and 96 MiB cleanup limits as the local .110 failure.
Every output matched the full decoded reference. 2,438 active readings,
no missing data. Peak +188.211 MiB, highest cleanup +66.930 MiB.
The first session's last native reading was at 172.056 seconds;
neither session reached the local 180.572-second service event.
This is independent evidence, not resolution of the local failure.
Replay: `node scripts/report-windows-mkv-scale.mjs --check`.

**Linux CPU: three 9.51 GB saves passed in one tab.**
[Chart](evidence/2026-12-21T07-31-46Z-mkv-minimum-series.html) ·
[Raw report](evidence/2026-12-21T07-31-46Z-mkv-minimum-series-transfer.json) ·
[Run](https://github.com/tanishqbaweja/fileconverter/actions/runs/50752004570).
Chrome 158 on 4ea1f1a1 remuxed the generated HEVC/AAC file three
times in 34.271, 36.006 and 34.211 seconds. Same input and full MP4
hashes as the independent reference. Highest Linux whole-tree private
resident increase +222.109 MiB, cleanup +94.277 MiB, just 1.723 MiB
to spare. No active sample missing. All outputs deleted, all nine
worker targets closed. Replay with
`node scripts/report-linux-mkv-writer-pair.mjs --check --minimum`.
No fresh session or manual external picker in this test. Do not
repeat the same series. This does not resolve Windows private bytes.

**Local Windows scaling: stop on the second 5.35 GB save.**
[2.96 GB, four valid saves](evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.html) ·
[5.35 GB, repeat rejected](evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html) ·
[process attribution](evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json).
On e29eb5e4, the private reader used one 256 KiB buffer, 20,401 calls
and no short reads on the first 5.35 GB save (87.047 s, +133.699 MiB).
The second exceeded the 250 MiB ceiling at +368.574 MiB. Chrome's
on-device model service alone was 286.141 MiB. All 1,969 active readings
are present, both workers closed and no media left behind. Replay:
`node --test tests/mkv-transfer-minimum-evidence.test.mjs`.
No more unchanged retries, disabled services, larger baseline, or promotion
of the smaller success into a release. The 9.51 GB Windows gate stays closed.

**Packed transfer passed on the 2.96 GB original.** [3+1 saves](evidence/2026-12-21T06-43-17-244Z-mkv-transfer-original-repeats.html)
· [cancellation and rejected writes](evidence/2026-12-21T06-41-21-830Z-mkv-transfer-small.json).
Chrome 159 on b0767401, 2,852 rather than 4,740 file writes.
All four outputs matched the full reference; 2,279 active readings,
0 missing. Peak +173.449 MiB; cleanup ≤17.961 MiB. This does not
clear the separate 5.35/9.51 GB failures. The larger fixtures already
averaged ~990 kB per handoff. Don't substitute a packing-only repeat
for a strategy addressing their actual bottleneck.

**Prior on-demand restart failed on the Windows original.**
[Three attempts](evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats.html) ·
[Native replay](evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats-sessions.json).
Two exact copies, then +375.336 MiB during the third and safe
cancellation. The new 237.398 MiB child could not be attributed.
No fourth save or scale run. Earlier 3+1 successes used eager restart.
Replay with `node --test tests/mkv-worker-lifetime-evidence.test.mjs`.

**Earlier on-demand restart trial, before the packed writer.**
[Same tab](evidence/2026-12-21T04-10-07-565Z-mkv-transfer-lifetime.json) ·
[Fault recovery](evidence/2026-12-21T04-12-10-767Z-mkv-transfer-small.json) ·
[Linux interruption](evidence/2026-12-21T04-14-59Z-mkv-standby-series.html) · [Public CI](evidence/2026-12-21-mkv-standby-ci.json).
The private transfer path now has one worker when loaded, then none
after success. On Windows all nine targets retired across three exact
outputs; no navigation, no GC. Cancellation and rejected writes
recovered in a separate check. Linux Chrome 158 never reached the first
completed save: 546/547 active measurements, two membership changes
and a late read (102 ms) at tick 708. The partial 9,290,948,013 B
was deleted. The previous cleanup failure is **not** resolved by
this result. No repeat with the same harness, service exclusions,
extra attempts or relaxed timing. Keep the Windows scale hold in place.
Replay: `node scripts/report-linux-mkv-writer-pair.mjs --check --standby`.

[Linux renderer diagnostic](evidence/2026-12-21T03-58-05Z-mkv-renderer-regions.html) on 7ba95246:
two exact 9,512,261,399 B saves. Save 2 failed cleanup at
+100.105 MiB. The same renderer's V8-labelled private mappings
rose 17.879 → 43.496 MiB across cleanup observations. Shared
mappings stayed near 4 MiB. Both jobs retired every active worker,
then created an idle replacement. No large transient reproduced,
no call-site attribution. Do not repeat this diagnostic unchanged.
Replay: `node scripts/report-linux-mkv-writer-pair.mjs --check --regions`.

**File-worker snapshot rejected and removed.** [Comparison](evidence/2026-12-21T03-36-43Z-mkv-snapshot-pair.html)
· [CSV](evidence/2026-12-21T03-36-43Z-mkv-snapshot-pair.csv) · [Windows recovery](evidence/2026-12-21T03-27-12-629Z-mkv-snapshot-small.json).
The a0527833 CPU trial verified both first MP4s but the new writer
was slower (75.070 vs 41.789 s), with a higher peak and higher
cleanup. Despite no per-write transfers, a renderer still grew
51.027 MiB in 99 ms. On its second save a changing tree and a
125 ms retry caused cancellation; this is not proof of an overage.
The writer was restored to ece2085b. Do not repeat either trial.
Investigate renderer allocation independently of buffer ownership
before another large job. No Windows or public qualification.
Replay: `node scripts/report-linux-mkv-writer-pair.mjs --check --snapshot`.

**Linux now has the missing measurement, and it fails.** [Graph](evidence/2026-12-21T03-13-12Z-mkv-scheduled-series.html)
· [CSV](evidence/2026-12-21T03-13-12Z-mkv-scheduled-series.csv) · [Diagnostic](evidence/2026-12-21T03-13-12Z-mkv-scheduled-series-transfer.json).
At 8cf4b342, Chrome 158.0.8127.88 on the CPU runner saved two exact
9,512,261,399-byte MP4s, then hit 252.395 MiB in save 3. 845/845
active samples, no retries. Each completed job left only its new idle
worker. At 13.580 s of job 3 the same renderer gained 63.215 MiB
private dirty in one interval. The rise was transient but it counts.
Cancellation completed and no generated data remains. No new Windows
measurement. Don't repeat this approach or adjust the sampler. Target
renderer allocations, with independent same-file evidence required
before advancing a new design. Replay without media:
`node scripts/report-linux-mkv-writer-pair.mjs --check --scheduled`.

**5.35 GB Windows repeat failed.** [Report](evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html) ·
[Session](evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json) ·
[Selector](evidence/2026-12-21T02-15-04-108Z-mkv-publication-ui.json).
Chrome 159 on ff815dbd validated the first 5,350,648,699 B MP4 in
94.987 s. The second save hit 348.184 MiB over blank. All 1,247
active readings were present. The same-birth on-device model service
alone accounted for 283.582 MiB at peak, after appearing 180.666 s
into the session. No worker-only change guarantees the cap while
this service runs. All outputs and scratch removed. No further 5.35
or 9.51 GB trials with these writers, service exclusions or changes
to the baseline. The public selector now identifies both failures.

**Windows original passed 3 + 1.** [Report](evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.html) ·
[Receipts](evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.json) ·
[CSV](evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.csv). Chrome 159.0.8154.110, headless,
18f03e46. The actual 2,958,573,265 B original produced the exact
2,962,151,594 B independently validated MP4 four times. All 1,388
active process-tree readings present. Highest incremental private
memory 199.410 MiB, largest job cleanup +58.219 MiB. This is a remux,
not a new full decode, re-encode, native picker test or speed claim.
Do not repeat the original on this build.

Historical command for the completed, failed trial above: the
`--mkv-transfer-scale-5gb-repeats=<small-stamp>:<small-sha256>` driver
required the [fresh small receipt](evidence/2026-12-21T02-04-07-147Z-mkv-transfer-small.json)
and the pinned original above. Same core for both modes:
`43691831594 0e2f2caa924413a1edc81c23c49c027dd952fec8`. Authenticate
the production sources, served writer, original raw archives, browser
and memory checks before generating scale data. The older same-thread
5.35 GB evidence does **not** certify this writer.

**Latest change:** the converter requests shutdown after its terminal
reply. On Windows, the [same-page control](evidence/2026-12-21T01-33-53-745Z-mkv-transfer-lifetime.json)
left two unresponsive old targets; the [changed worker](evidence/2026-12-21T01-38-02-557Z-mkv-transfer-lifetime.json)
left only its new idle replacement after each small save. This is
observed worker closure, not proof that a specific memory leak is fixed.
The [Windows recovery check](evidence/2026-12-21T01-47-49-604Z-mkv-transfer-small.json)
also matched the exact served nested worker and all five close events.

The changed [Linux trial](evidence/2026-12-21T01-43-19Z-mkv-cooperative-series.html)
at 5be1fc8b cancelled its first save at 7,254,869,146 bytes. Active
tick 612 was unavailable: a process exited and both fresh censuses
saw the tree change. The three reads took 110 ms in a 100 ms window.
All 3 dedicated targets closed during cancellation. No MP4, completion
time or cleanup delta qualified. Do not repeat that implementation or
extend the sampling window. No Windows scope follows from Linux.

**Prior implementation, do not ship or rerun unchanged.** The [three-save test](evidence/2026-12-21T01-15-38Z-mkv-transfer-series.html)
on cbc43c71 completed three exact copies of the reference MP4 in a single
Linux Chrome tab (38.990/49.672/44.705 s, stream copy). Peaks stayed
below 250 MiB; cleanup above the same loaded baseline reached
86.973/93.992/**125.574 MiB** (limit 96). The third save failed.
The same renderer grew 25.496 MiB of the 31.582 MiB increase from the
second to third cleanup. The page JS heap alone accounts for only 0.199
MiB of growth. The monitor does not identify which worker, native
allocation or reference was responsible. Investigate actual worker
lifetimes and ownership before testing a different implementation.
No forced collection, service exclusions or new baseline. The [hosted
checks](evidence/2026-12-21-mkv-transfer-ci.json) passed on d240df3c;
they do not replace Windows whole-tree or manual checks.

[Full A/B](evidence/2026-12-21T00-48-22Z-mkv-writer-pair.html) · [First repeat attempt](evidence/2026-12-21T00-56-33Z-mkv-writer-repeat.html) · [Windows recovery](evidence/2026-12-21T00-43-09-536Z-mkv-transfer-small.json).
On the same Linux runner and exact 9.51 GB fixture, the direct writer
settled at +98.246 MiB (failed), the single-slot transfer worker
at +64.012 MiB (passed). The dominant child was a renderer, identified
using birth checks and CDP on this run only. Browser + renderer
accounted for +60.949/+55.883 vs +56.531/+26.156 MiB. No evidence
that the gain generalizes. Peak was higher and elapsed time slightly
longer with transfer. Both MP4s verified byte for byte. Chrome 159 on
Windows passed the new small cancel/write-failure and recovery gate,
not full-size release. The first Linux repeat series on d240df3c was
cancelled for missing process readings. Do not count the A/B save as a
same-page repeat. Replay without media:

```text
node scripts/report-linux-mkv-writer-pair.mjs --check
node scripts/report-linux-mkv-writer-pair.mjs --check --repeat
node scripts/report-linux-mkv-writer-pair.mjs --check --series
node scripts/report-linux-mkv-writer-pair.mjs --check --cooperative
```

## Previous large MKV → MP4 • full Linux output verified, release held

[5.35 GB](evidence/2026-12-21-linux-mkv-scale.html) · [9.51 GB](evidence/2026-12-21-linux-mkv-seek-aware.html) · [prior failed validation](evidence/2026-12-21-linux-mkv-concurrent.html).
Synthetic HEVC + AAC, headless Chrome 158, Ubuntu CPU runners, private
production engine, browser handle adapter. The 5.35 GB job passed in
17.466 s. The complete 9.51 GB MP4 matched the independently decoded
reference in 34.104 s, 182.797 MiB peak above blank with all 344 active
samples present. It failed post-job cleanup at +99.402 MiB vs +96 allowed.
All files removed. These are single stream copies, not Windows repeat
or transcode evidence. Do not repeat unchanged. Keep the Windows holds,
full-tree formula, and 250/96 limits. Replay without media:

```text
node scripts/report-linux-mkv.mjs --check
node scripts/report-linux-mkv.mjs --check --near
node scripts/report-linux-mkv.mjs --check --concurrent
node scripts/report-linux-mkv.mjs --check --seek-aware
```

## Raw H.264 → WebM • shipped engine and browser checks passed

[Release evidence](evidence/2026-12-20-avc-webm-release-ci.json):
all seven files rebuilt from source on 143996e3. After a stale test
assertion was corrected (5986bb80; identical converter), 3,417 portable
tests passed, four skipped, plus 25 hosted privacy and offline tests.
Both affected Playwright conversions passed locally. The earlier 1,014
cases below are historical and were not repeated for this update.

[Small inputs and caps](evidence/2026-12-20T22-51-15-526Z-avc-webm-matrix-comparison.html) · [Original reader repeats](evidence/2026-12-20T23-00-11-151Z-avc-webm-repeat-comparison.html) · [Recovery and final VP8 reader](evidence/2026-12-20T23-16-24-561Z-avc-webm-recovery-comparison.html) · [Source reproduction](evidence/2026-12-20-avc-webm-rebuild.json).
Source build 50690598918, rebuilt byte-for-byte in 50692755401.
Chrome headless, same full 145,801,019 B input, 1,560 pictures,
65 seconds, 24 fps. Use the **unshared solo** engine, not the
threaded versions. VP8 additionally needs the reusable input buffer.
All three repeats and two interruption recoveries verified per codec.
See [VP8 repeats](evidence/2026-12-20T23-13-10-960Z-avc-webm-vp8-stress.json) and [VP9 repeats](evidence/2026-12-20T22-53-51-790Z-avc-webm-vp9-stress.json).
No new full movie test. No change to the HEVC memory hold.

**Packaged.** [Limit](evidence/2026-12-20T23-33-50-124Z-avc-webm-limit.json) · [Online/offline](evidence/2026-12-20T23-30-10-965Z-avc-webm-offline.json) · [Controls](evidence/2026-12-20T23-32-03-833Z-avc-webm-caps.json).
The eight release saves reproduced the monitored qualification bytes.
VP8 and VP9 decoded to 1,560 pictures over 65 s instead of 62.4 s.
The public size ceiling stays 145,801,019 bytes per file. Worst measured
delta across these release checks was 240.563 MiB on a short offline
save. No new MKV, native picker or manual browser acceptance. Use
`npm run build:avc-webm` on Linux for fresh source reproduction.
Do not rerun unchanged. Replay without Chrome:

```text
node scripts/report-avc-webm.mjs --check
node scripts/report-avc-webm-repeat.mjs --check
node scripts/report-avc-webm-recovery.mjs --check
node scripts/report-avc-webm-release.mjs --check
```

## Raw H.264 → MP4 • corrected playback and seeking

[Three-run report](evidence/2026-12-20T22-15-41-962Z-h264-to-mp4-stress.html) · [Cancellation](evidence/2026-12-20T22-20-55-314Z-elementary-video.json) · [Write recovery](evidence/2026-12-20T22-23-28-661Z-elementary-video.json).
The former 25 fps reconstruction shortened a 24 fps control to 3.84 s.
The production path now copies the pictures at 24 fps, 4.000 s for the
control and 65.000 s at the published limit. Peak 212.441 MiB for the three
repeats; 230.230 MiB including recovery. The first recovery runner failed
on navigation after the cancellation and next save; the missing write
rejection was verified separately. Recheck with `node scripts/report-avc-clock.mjs --check`
and `node --test tests/avc-fragment-clock.test.mjs`. Do not rerun those
conversions. The shipped WebM tests above also verify 4.000 seconds.
The large HEVC MKV hold remains. The earlier hosted results below
predate this change.

## Hosted tests • 1,014 browser cases passed across matching production inputs

[Results and hashes](evidence/2026-12-20-hosted-regression-38f17efc.json) · [Release blockers](RELEASE_BLOCKERS.md).
The original workflow failed eight unit checks; the first new controls job
failed two cases. Both affected jobs passed after fixes. The combined count
is 966 original conversion-suite cases, 23 controls/IVF cases and 25 privacy,
offline and hosting cases. No prior controls results counted twice. The
portable job passed 3,393 checks with four skips. It did not run 165 files
requiring separate qualification. Do not rerun unchanged suites for coverage.

**Large-video release remains on hold.** The corrected 9.51 GB MP4 repeat
peaked at 382.535 MiB; the full HEVC MOV repeat reached 329.309 MiB.
Neither passes the 250 MiB whole-tree limit. Hosted tests do not change that.

## Private H.264 encoding • real output, picture quality failed

[High vs Constrained Baseline](evidence/2026-12-21T02-20-13-283Z-software-avc-comparison.html).
Both used the same Chrome 159 build, source hash, quality mode, 4 Mb/s
target, 24 fps, colors and frame size. High was confirmed by the SPS
and FFprobe, not just the requested configuration. SSIM 0.971144 vs
0.971118, below 0.98. Both also failed the standalone stream clock
check despite correct packet durations. No further profile-only trials
or scaling this encoder. The remaining priority is compatible stream
preservation on real published media paths, not repeating the held
MKV writers. Replay: `node scripts/report-software-avc.mjs --check --profiles`.

[Three runs](evidence/2026-12-20T21-30-06-833Z-software-avc-comparison.html) · [4 Mb/s detail](evidence/2026-12-20T21-30-06-833Z-software-avc.json).
Chrome 159, WebCodecs with a software preference, 72 generated I420
frames each. 1920×804, 24 fps. Only the final run checked all packet
durations and the sequence header independently: 24 fps, but raw probe
summary fields conflict. Best SSIM 0.971118 (minimum 0.98). No new
public route. Replay `node scripts/report-software-avc.mjs --check`.
Do not run these settings again or scale them to the full original.
This rules out this encoder configuration at the tested bitrates,
not H.264 packet copy. No HEVC decode, muxing, audio, accelerator proof
or large-file memory claim. The Chrome service problem below still stands.

## MKV → WebM copy • size guard, not large-file acceptance

[Size comparison](evidence/2026-12-20T21-02-46-104Z-webm-scale-5gb-comparison.html) · [Picker and worker](evidence/2026-12-20T21-15-48-499Z-mkv-publication-ui.json).
Chrome 159 copied the 265 MB VP8/Opus input once. Replaying the validator
fixed an omitted/empty tags comparison; the original failure is retained.
At 5,376,999,627 B the same route stopped at 265.316 MiB above blank.
The on-device model service was identified at the cutoff (135.098 MiB)
and later reached 271.969 MiB. The partial file was removed. Do not
repeat revision 6772dccd, relax the memory formula, or infer a speed
gain from the partial output. Replay without media:
`node scripts/report-webm-scale.mjs --check`.

MKV → WebM stream copy is now restricted to 222,942,211 bytes per input,
including batches and direct worker calls. The manual guard uses the same
published evidence as the selector. Automatic switches in either direction
also check the proposed route's file size for MKV and MP4. No change to
video re-encode limits, the two lossless HEVC holds, or the 403 route count.

## Current Chrome 159 blank control • 258.301 MiB above blank with no converter

[Comparison](evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child-comparison.html) · [Native control](evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child.json).
At 180.469 s the on-device model service appeared on about:blank.
The same installed Chrome library was used for both MOV runs and the
MP4 scale checks. The 5.35 GB spike previously marked unknown is now
identified by its own creation-matched CIM record. The MOV repeat
still has no such proof. The publication harness now uses the fast
native-bracketed role check across all phases for large jobs.
Do not infer that future app changes alone can guarantee a ceiling
below the observed no-app peak. No process exemptions, delayed starts,
larger blank baseline or release decision. Recheck without opening
Chrome: `node scripts/report-late-chromium-child.mjs --check`.

## Full original → MOV • correct contents, repeat memory failure

[Repeats and recovery](evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats-summary.html). Five exact full saves across
three fresh Chrome sessions including the independently decoded one.
The third same-page repeat was cancelled at 329.309 MiB over blank;
cleanup was 274.359 MiB over loaded idle. A new child appeared 181 s
after Chrome launch; subtype unavailable, not proven to be the model
service. The independent cancellation and write-rejection recoveries
passed. Do not retry unchanged, remove Chrome services, or count the
fresh runs as three consecutive successes. The public hold stands.

[Graph and comparison](evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov-summary.html) ·
[Full job](evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov.json) · [Name atoms](evidence/2026-12-20T19-51-49-009Z-hevc-mov-names.json).
13.671 s browser worker, 591.846 s independent video decode. 2,962,296,028
bytes, 170.270 MiB above blank. Source unchanged and output removed.
This supersedes the older “no correct MOV fallback” diagnosis for this
private engine only. No public change, MP4 near-10 GB fix or transcode.
Do not repeat the full decode for identical files. Verify offline:
`node scripts/report-mkv-hevc-mov.mjs --check` and
`node --test tests/mkv-hevc-mov.test.mjs`. The latter binds track name
proof to the exact file identity, SHA and validation time. Replay
the series via `node scripts/report-hevc-mov-series.mjs --check`.
No manual OS picker claim.

## H.264 MKV → MOV and 3GP • timing fixed in the public worker

[Production runs and recovery](evidence/2026-12-20T20-36-46-944Z-mkv-iso-aac-summary.html) ·
[Variable cadence](evidence/2026-12-20T20-45-24-796Z-mkv-iso-aac.json) ·
[Offline conversions](evidence/2026-12-20T20-43-41-142Z-mkv-iso-aac.json) ·
[Public picker](evidence/2026-12-20T20-47-34-590Z-mkv-publication-ui.json) ·
[Build comparison](evidence/2026-12-20-mkv-iso-release-build.json).
These results supersede the earlier private H.264 experiment and
the MOV/3GP trim warning below. Two existing routes now use a dedicated
32 MiB engine, JSPI and BYOB. The worker preserves declared AAC startup
trim and tested video intervals. Standard release paths, no engine flag,
Chrome 159 headless. Three independently decoded saves per destination:
163,327,853 B in 1.659–1.841 s. Including fresh-session recovery, peak
incremental private memory was 165.320 MiB for MOV and 149.648 MiB for
3GP. Server-stopped saves matched after an online picker reload.
Replay: `node scripts/report-mkv-iso-clock.mjs --release --check`.

403 public profiles on this branch. This is stream copy, not re-encoding
or multi-gigabyte qualification. MPEG-TS still drops declared trim.
HEVC → MOV stays hidden for the full original; see the repeat failure
above. No manual picker test or hosted deployment claimed.

## Matroska attachment preview • 403 public profiles unchanged

[Public headless check](evidence/2026-12-20T18-48-06-737Z-mkv-publication-ui.json).
Source details and the conversion plan now separate declared attachments
from playable streams. On test.mkv, the preview reports one PNG, 25,923 B.
The 64 KiB ceiling remains. 16,432 B read, compared with 65,524 B before
the change. Separate [parser timings](evidence/2026-12-20-matroska-attachment-inspection.json)
show a small cost for the extra range requests. Not a conversion test.

## Private video with FLAC audio • 403 public profiles unchanged

Two [MKV saves before an MP4 routing failure](evidence/2026-12-20T18-15-14-615Z-video-flac.json),
the [corrected MP4-only save](evidence/2026-12-20T18-17-42-367Z-video-flac.json), and
[interruption recovery](evidence/2026-12-20T18-20-17-022Z-video-flac.json) use CPU build 50661350249.
Both H.264 and HEVC were copied, not re-encoded. Decoded 16-bit PCM
matches the scalar reference exactly on three distinct fixtures. Host
AAC decoding differs; don't claim all decoders are bit-identical.
The private output lacks a seek index and duration. No large save yet.
Replay with `node --test tests/video-flac-evidence.test.mjs`.

[Full original: failed](evidence/2026-12-20T18-30-18-460Z-video-flac-original-summary.html).
The full streaming validator is implemented but a memory cutoff stopped the
job before output closure. 380.305 MiB over blank at 80.907% of the media
timeline. The largest new child alone held 271.289 MiB; role unknown.
No file retained. After the initial census missed shutdown, all 43 recorded
PIDs were absent in a later check. Policy refused removal of non-output
scratch at `work/mkv-static-delivery-wbo7ZP` (181,152,350 B).
The [new graceful close](evidence/2026-12-20T18-37-02-513Z-mkv-publication-ui.json) removed its own
separate profile without a forced stop. Replay the full failure offline
with `node scripts/report-video-flac-original.mjs --check`.

Do not retry this exact build, race the service start, discount processes
or repeat the CPU matrix. The new child by itself exceeds the entire
budget. Keep this path private. A future large-video test needs a material
strategy change addressing the whole-tree limit. Continue unresolved
requirements in the audit, not further variants of this test.

## MKV → SRT now available • 403 profiles

[Stress checks](evidence/2026-12-20T17-40-34-029Z-mkv-to-srt-stress.html) · [normal-page picker](evidence/2026-12-20T17-52-09-651Z-mkv-subrip-picker.json).
One explicit UTF-8 SubRip track from an MKV up to 2,958,573,265 B.
Six verified saves plus the normal-page picker-adapter save. All
186,087 B with 2,590 matching cues. Worst peak including normal page
183.801 MiB. Two successful recovery cases, no output retained. Replay
`node scripts/report-mkv-subrip.mjs --check` before considering any
additional media run. No ISO timed-text promotion, native dialog test
or new large-video conversion claim. Older counts below are historical.

## MKV → raw HEVC: enforce the verified size, not the failed large experiment

[Comparison](evidence/2026-12-20T17-12-00-451Z-mkv-hevc-repeat-comparison.html) · [Chrome refusal](evidence/2026-12-20T17-20-04-267Z-mkv-publication-ui.json).
The 2,958,573,265 B source failed the original, shared-writer recovery,
and single-worker repeat gates. All eight completed saves matched
the normalized HEVC video; none establishes repeatable large-file use.
The release keeps its original reader and limits MKV → raw HEVC to
148,952,609 B per file. The experiment is archived at `ef5e4880`.
Do not rerun its cold gate or try to outrun Chrome's service startup.
Replay the five sessions with `node scripts/report-original-hevc.mjs --check`.
This does not change either MP4 hold. Further full-file experiments
need a material change that addresses the measured whole-tree failure.

## Video with sound: keep private MPEG-4 + AAC builds out of the selector

[Measured results](TESTED.md) · [public warning](evidence/2026-12-20T15-36-38-482Z-mkv-publication-ui.json).
Seven builds missed rate or quality. Single-vector B pictures with RD
passed the fixture thresholds, but the 96 MiB build failed recovery
cleanup. The [64 MiB single-worker build](evidence/2026-12-20T16-30-39-731Z-mkv-mpeg4-aac-bframesrd.json)
matched both outputs exactly and [passed recovery](evidence/2026-12-20T16-32-09-268Z-mkv-mpeg4-aac-recovery-bframesrd.json).
Both interruptions on the original left empty or absent output. The
recovery saves were 12-second fixtures, **not the full movie**.
The [full-source run](evidence/2026-12-20T16-43-03-385Z-mkv-mpeg4-original-summary.html)
then failed at **365.922 MiB** after 116.875 s of media. 1,452 active
samples, none missing. A newly observed Chrome child (role unknown)
held 236.758 MiB at the peak. Normal cancellation, closed writer,
empty queue, all four readers released, no output retained. Do not
run this implementation again unchanged or infer a different process
role from the older remux. Replay without media via
`node scripts/report-mkv-mpeg4-original.mjs --check` and
`node --test tests/mkv-mpeg4-aac-evidence.test.mjs`. The public Part 2 route is silent.
The [older six MPEG-2 passes](evidence/2026-10-20-jspi-cold-repeat-independent-analysis.json)
were a different implementation; [normal production](evidence/2026-10-24-normal-opfs-original-analysis.json)
failed at 434.852 MiB. No change to the lossless hold below.

## MKV → M4A: corrected audio timing, no new public route

[Report](evidence/2026-12-20T15-05-59-196Z-m4a-original-summary.html) ·
[test log](TESTED.md) · [adverse jobs](evidence/2026-12-20T15-10-07-841Z-m4a-recovery.json).
The old extraction copied compressed AAC but lost the declared initial
skip. Corrected production output from the full original matches all
289,221 packets and the complete reference PCM. Three repeats, one fresh
session, two more full saves after interruptions: 249,428,010 B each,
3.254–3.435 s. Peak full tree 187.355 MiB. No media retained. Do not
rerun these unchanged. Check the raw logs offline with
`node scripts/report-m4a-original.mjs --check`. This is audio only,
not resolution of the large video failure below. Do not repeat the
18-job CPU matrix for these changes.

## Media batch preflight and MKV AAC trim

One worker checks every header before the first save. Changing the reviewed
file does not override a batch blocker. FFmpeg retires each completed codec
worker before the next destination. [Same two MKVs](evidence/2026-12-20T14-44-21-891Z-media-batch.json):
peak 236.055 MiB after the earlier 278.168 MiB failure. MPEG-TS preserved
the video and AAC payload but not MKV CodecDelay. Both decoded audio hashes
differed, exactly explained by the 1,024 source skip samples. No automatic
TS selection for this case; explicit copies warn about playback. Do not
repeat the failed PCM comparison without a new timing strategy. Use
tests/media-batch-evidence.test.mjs for offline replay. No new public routes.

## Public raw video preview covers the four previously skipped inputs

[Result](evidence/2026-12-20T14-25-44-885Z-elementary-video.json). 25/25 published FFmpeg input
formats have parser and worker dispatch. Production H.264, MPEG-2,
MPEG-4 Part 2 and HEVC previews and saves passed. 112 checks including
memory replay passed. This is first-header inspection, not full source
validation, stress, or a new public format. Do not repeat unchanged.
The new inspection worker and plan change the production bundle; the
large MKV results below remain historical, not acceptance for this revision.

## Large MKV: near-10 GB repeat failed. Keep the lossless MP4 route private.

[Comparison](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-comparison.html) · [Session replay](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-sessions.json) · [Raw result](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats.json).
Normal Chrome 159 passed the first 9.51 GB save (102.810 s, 203.344 MiB)
but the second exceeded 250 MiB. A birth-matched on-device model service
used 265.184 MiB at the 382.535 MiB full-tree peak. The 5.35 GB run also
had a separate spike to 347.004 MiB between conversions, now matched
to the model service via that session's saved native and CIM records.
The app's bounded queue and 24 MiB Wasm are not large enough to explain
or fix the 132.535 MiB overage. Earlier blank control:
[no selected media, earlier Chrome](evidence/2026-10-22-chromium-startup-model-service.json).
The comparison does not establish what triggered the service.

No unchanged repeats, browser hopping, timing workarounds, relaxed limits
or service exclusions. Do not expose the old incorrect muxer. The exact
tested assets still live under fixtures/qualification-tools and the pipeline
is gated to localhost. Before any future release, require a material change
addressing the service peak, repeat evidence on a normal browser, a separate
auditable package, direct production handle routing, offline/privacy checks
and registry/disclosure updates. Preserve the other remux profiles. Continue
independent product work while that constraint remains. To recheck these
receipts **without launching Chrome or writing media**:

```text
node --import ./scripts/lib/hidden-unit-subprocesses.mjs scripts/report-mkv-static-repeat.mjs evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats.json
```

## Earlier size gates: 3+1 active-window checks passed

[5.35 GB data](evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json) · [Report](evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html).
The same one-slot build passed three same-page saves plus a fresh session.
Max peak 200.441 MiB; max cleanup 60.133 MiB. This supersedes the old
5.35 GB rejection for this exact new build only. Do not rerun the passed
sizes unchanged. The subsequent 9.51 GB run is recorded above.

With isolated progress layout, the private one-slot writer passed four
full saves in normal headless Chrome, peak 203.117 MiB and worst cleanup
52.703 MiB. Fresh-session cleanup 38.918 MiB. [Results](evidence/2026-12-20T13-54-28-211Z-mkv-pipeline-original-repeats.html).
The earlier rejection below is historical. Do not repeat that gate.
The 5.35 GB test command at revision 090827e2 was:

```text
node --import ./scripts/lib/hidden-unit-subprocesses.mjs scripts/qualify-mkv-direct-reuse.mjs --mkv-pipeline-scale-5gb-repeats=2026-12-20T13-54-28-211Z:67d743b62f94141c307ea4db78b7bd9d56617f549731138a400a7b2615cfd16f 43691831594 0e2f2caa924413a1edc81c23c49c027dd952fec8
```

## Earlier build: four correct pipeline saves; cold cleanup failed

The new private one-slot pipeline completed three same-page conversions of
the original, then one in a fresh normal Chrome 159 session. Each wrote an
identical 2,962,151,594-byte MP4 in 11.974–15.107 s. All four peaks were
under 250 MiB. **Do not publish or scale this build**: cleanup in the fresh
session was 130.410 MiB above loaded idle (limit 96). The same renderer
grew by 115.539 MiB from loaded to cleanup, browser root by 21.930 MiB.
This is a process attribution, not proof of retained video buffers.

The serial comparison stopped at 260.043 MiB, so no relative speedup is
established. Do not retry these builds, extend the observation period, or
revisit the old staged writer-lock or read-ahead variants. For the next
large-video attempt, require a concrete reduction in retained renderer
memory on the direct pipeline first. The separate 5.35 GB background-service
failure remains relevant. [Report](evidence/2026-12-20T13-35-24-978Z-mkv-pipeline-original-repeats.html)
· [Data](evidence/2026-12-20T13-35-24-978Z-mkv-pipeline-original-repeats.json).

## CPU verification — 1,006 distinct browser checks covered across platforms

At `6ffb10c2`, 18 parallel CPU-only Colab jobs dispatched, 17 returned
results, 10 passed strictly on the first run. All 554 remux and 22 privacy
tests passed. After removing six duplicate executions, the initial run had
973 distinct passes. Eight more passed on targeted Linux recovery, 25 on
installed Windows Chrome only. [Reconciled report](evidence/2026-12-20-colab-browser-reconciliation.json).
All owned sessions gone. Do not repeat the matrix for coverage. This is not
a qualifying Windows stress run. The [pinned generator](evidence/2026-12-20-colab-mkv-source.json)
reproduces the exact 5.35 GB input in a CPU VM without sharing the original.

## Large MKV release decision: reject the current MP4 builds and HEVC → MOV

Do not repeat browser variants or tune tiny buffers on the same implementation.
The [5.35 GB direct failures](evidence/2026-12-11-mkv-repeat-change-headroom.json)
rule out a renderer-only fix for the observed Chrome process tree. The two
corrected implementations are not releasable under the 250 MiB cap.
The original can reach MOV in 46.287 s at 222.566 MiB, but also failed
[independent preservation checks](evidence/2026-12-20-mkv-original-mov.html).
No MOV fallback for HEVC. A future replacement needs exact timeline and trim
and a materially different memory strategy. Other release checks can proceed.

The [production selection check](evidence/2026-12-20T12-37-58-536Z-mkv-publication-ui.json)
verifies a compatible H.264/AAC default and explicit destination choice for the
full original. No automatic incompatible OGV, lossy MP4 or audio-only default.
Workers enforce the MOV restriction per file. The 402 profile IDs do not
imply all codecs within every pair. Headless only; no manual picker claim.

## Private DOCX now preserves explicit conditional table fills

Named and packed row/cell masks now select supported solid fills with the
existing `tblLook` gates and precedence. Named flags supersede the packed
value, row and cell conditions combine, and direct shading/clear still win.
A fixed-width mask per open row or cell replaces the old fallback; existing
last-row CSS, bounded writer, and physical merge patch are unchanged.

Normal-service headless Chrome 159 saved four byte-identical 218,175 B HTML
files. The independent parser validated all text and 19 cells, including five
explicit fill cases. Chrome confirmed 12 rendered colors by reading only
5,115 saved bytes. The oracle rejected all 20 negative controls. Payload
cancellation after 2,424,832 bytes and injected write rejection left no file.
Peak **89.328 MiB** over clean blank across 418 valid active samples and no
unavailable samples. No forbidden requests; 42 observed browser PIDs,
the server, and owned scratch gone, `test.mkv` unchanged. No promotion,
exact Word geometry, broader browser, speed or scale claim.
[Receipt](evidence/2026-12-12T01-23-02-911Z-docx-html-qualification.json).

## Published MP4-to-AVI passed its current normal-Chrome memory recheck

Installed headless Chrome 159 ran three production direct-handle saves with
normal browser services. The regenerated 191,718,445 B fixture matched the
September source SHA-256 exactly, and all three 198,392,670 B AVI files
matched the historical output SHA-256. Independent validation checked all
compressed video and audio packets, full decode, midpoint seek, and 24
OpenDML segments with both stream indexes. Worst whole-tree memory was
**166.387 MiB** above the same Chrome blank; 216 valid conversion samples,
none missing. Worst loaded-idle cleanup delta **22.906 MiB**. One pending
256 KiB write and 62 app requests with zero forbidden. Cancel after 16 MiB
of the final copy left no Browser storage entries.

The inner profiler wrote PASS and the complete report. The outer process
inherited a native command timeout and interrupted automatic teardown after
the report. Independent reconciliation found all 47 observed Chrome births
and both named launch roots absent; reused PIDs were left alone. Both exact
owned directories were removed, including the regenerated source, profile,
and any saved copies. Protected size/SHA-256 unchanged. The wrapper now
keeps per-command fixture/build deadlines separate from the browser driver
and verifies recycled PIDs by birth. This scope is closed; do not repeat
unchanged to retest the wrapper. No optimization, cold-repeat, broader
browser, native picker, or near-10 GB claim.
[Receipt](evidence/2026-12-12-mp4-avi-normal-chrome-regression.json).

## Real MPEG-2 encode, handoff and in-app save passed after a second schema fix

The first actual encode reached a closed stage but the now-present native
audio-quality audit (`automatic`, code 0, no policy) was still outside the
handoff schema. It failed before creating a saver. The validator now copies
only that exact three-field audit for private MPEG-2 and software VPX,
rejecting other settings and extra data. The existing timeline and byte
validation was retained.

Normal-service headless Chrome 159 performed one real HEVC/AAC → MPEG-2/AAC
encode through the actual Convert button. The encoder retired before the
saver started. The app displayed “Saving”, “Finalizing save”, then “Saved
100%”. Independent FFmpeg/FFprobe validated all 288 decoded frames in the
1,824,414-byte MP4, 0.985745 SSIM, a 0.313 ms largest video timestamp delta,
and exact copied AAC packets. Whole-tree peak was 163.844 MiB over blank,
573 valid/0 unavailable samples (15 during conversion), zero forbidden
app requests, 30 observed Chrome PIDs gone, all owned scratch removed,
and the full protected fixture hash unchanged. Small private test only;
no speed gain, public route, scale, or native picker certification.
[Passing receipt](evidence/2026-12-12-mpeg2-ui-handoff.json) ·
[Initial failure](evidence/2026-12-12-mpeg2-ui-handoff-first-attempt.json).

## Staged saves report their own progress and stop before a cancelled commit

Input EOF is not a saved output. Active jobs now show at most 99%; during a
staged save the UI switches to copied bytes and a copy-only rate/ETA. After
the last byte it shows finalization without estimating the close. The worker
checks cancellation immediately before committing. The stage handoff now
accepts safe byte/clock counters already produced by the media bridge but
rejects malformed clocks and saver-owned progress supplied by the encoder.

The built saver passed four headless Chrome checks using owned OPFS file
handles: two exact 1,048,593-byte saves plus pre-copy cancellation and an
injected write failure that both preserved the original three-byte file. At
most one 512 KiB write was pending; all four stages and the run's scratch
were removed. A unit control cancels after the final 17-byte write and
proves close is never attempted. Historical held-writer evidence still
replays the original compiled hashes; that candidate remains excluded.
This is saver/telemetry evidence, not a media encode, a picker review, a
speed claim, or a change to the outstanding large-MKV memory gate.
[Saver receipt](evidence/2026-12-12-staged-save-progress.json).

## MKV input read-ahead rejected after both matched timing orders

The private experiment reused the same 256 KiB BYOB slot to start the next
read while the unchanged 1 MiB writer was busy. Four fresh normal-service
Brave arms copied the exact same 256 MiB synthetic input and independently
hashed every output byte. **1.809→2.315 s** and **2.219→2.254 s**: the
candidate was slower in both orders (+28.0% and +1.6%). Counts were
1,155/1,157 physical reads ahead versus 1,035/1,033 ordered. Peak deltas
**+31.449 / −64.160 MiB**, cleanup deltas **+7.805 / −16.246 MiB**.
No repeatable aggregate-memory gain. Byte-exact unit seeks and cancellation
passed, and every owned browser/profile and output was removed.

Leave read-ahead out of production and do not rerun this exact candidate or
advance it to 5.35 GB. More physical reads were observed; these runs do not
establish the cause of the slowdown. No media conversion, release, or change
to the existing large-MKV failure. [Matched receipt](evidence/2026-12-12T00-37-53-342Z-mkv-io-read-ahead-ab.json).

## DOCX inherited table colors verified in saved HTML

Headless Chrome used its own stable clean baseline and the real private
DOCX-to-HTML worker. Four 218,450 B saves matched the independent structure
and text oracle exactly. Chrome computed all 12 expected styled cell colors,
including final-row corner precedence and an explicit clear, from 5,390
bounded bytes physically read from the first saved HTML. Payload cancellation
and injected write rejection left no output; the final save matched.
Full-tree peak **109.539 MiB**, worst cleanup **50.316 MiB** over loaded idle;
383 valid active samples with none missing. No forbidden requests; all 41
observed browser processes, server and disposable data were removed, and
`test.mkv` stayed unchanged. No public promotion, exact Word geometry,
speed, scale or native picker claim.

The first physical save was rejected by the old reference: the fixture put
the styled table before the long tail and the oracle put it after. The
correction checked exact order and sought to the validated byte range;
production code and expected colors did not change.
[Passing save and recovery](evidence/2026-12-12T00-29-48-751Z-docx-html-qualification.json) ·
[First physical save](evidence/2026-12-12T00-26-12-156Z-docx-html-qualification.json).

## XML-to-NDJSON spends less time waiting between small events

The XML worker drains each decoded input chunk lazily and encodes events
synchronously until the next actual write, without increasing buffers or
lowering the existing XML validation. It releases its BYOB reader on success,
parser error, cancellation and write rejection. Matched headless Chrome
medians: **394.295 → 344.165 ms** (many short events) and
**139.225 → 124.935 ms** (long Unicode/entities). Both arms matched each
independent Python-authored output byte. A DTD after 786,432 bytes had been
written was rejected with no output left. A separate Node timing was mixed.

The exact matched worker passed one real **134,250,229 B → 126,748,397 B**
scale control in **3.655 s**; all 484 chunks matched. Whole-tree peak
**122.164 MiB** over blank; cleanup **16.184 MiB** over loaded idle,
34 valid active samples, no forbidden traffic, all 48 observed Chrome PIDs
and owned scratch gone. This is not matched scale speed, a scale repeat,
manual picker coverage or a release approval.
[Browser A/B](evidence/2026-12-11T23-22-00-478Z-xml-token-batches-browser.json) ·
[Scale](evidence/2026-12-11T23-25-59-387Z-xml-token-batches-scale.json).

## Production source inspection recognizes Ogg Vorbis and Opus comment tags

The worker now reports common text and standard picture-tag declarations
for the first Ogg Vorbis or Opus comment packet, with an eight-page, 64-field,
4,001-byte extra-read bound. It skips long values by offset and never decodes
artwork. Actual headless Chrome showed exact counts **9,681 / 67,991 bytes**;
FFprobe independently confirmed real text and attached PNG in each fixture.
The inspector did not read either picture value, 13 local requests and zero
forbidden requests were observed, and the scoped profile/server were removed.
This adds source disclosure only; conversion, output metadata and release
milestones are unchanged. [Receipt](evidence/2026-12-11T23-12-19-240Z-ogg-comment-declarations.json).

## MKV: quantify the minimum memory change before another full run

Offline replay authenticated four normal-service headless failures on the same
exact 5.35 GB fixture. Each failed job retained its original blank and whole-tree
peak. A hypothetical uniform 24 MiB saving (the recorded terminal Wasm size,
not a realizable saving) still leaves December Chrome, Edge and Brave
**69.395 / 29.039 / 33.496 MiB** over the unchanged limit.

As a separate planning bound, even eliminating all positive growth of renderers
already present and birth-verified at loaded idle leaves **316.777 MiB** in
December Chrome, with nine known samples still failing. The residual maximum is
not at the original peak. Unknown/new processes, browser services and all other
memory stay in the calculation. Edge and Brave would need savings equivalent
to at least **44.8% / 50.3%** of that observed renderer growth across their
violating samples, if nothing else changed. No implementation or new run has
achieved those reductions. Keep the route withheld. Do not reserve another large
run for a Wasm-only tweak or a cross-browser intervention confined to these
renderers; first measure a distinct candidate against the corresponding target
on a bounded control. [Reproducible replay](evidence/2026-12-11-mkv-repeat-change-headroom.json).

## Earlier DOCX table-style attempts stopped before conversion

Private DOCX-to-HTML now resolves solid named/default table styles, inheritance,
bands, and corner precedence. A fixed CSS rule applies final-row colors without
buffering the table. Explicit cell clears, direct overrides, and nested tables
remain distinct. Explicit condition masks and geometry/pattern fidelity are not
implemented. Both headless runs stopped at the unchanged 30 s/five-sample/
8 s/2% clean blank baseline, with zero app requests or conversions. The raw
blank process trees varied from 303.473 to 431.184 MiB and 271.027 to
514.672 MiB respectively, with no missing samples. These are absolute blank
totals, not conversion increments. The retry skipped app-only storage cleanup
on `about:blank` and requested graceful closure; the startup instability and
slow child teardown remained. Both exact scratch directories were later
removed after proving all observed births gone and leaving recycled PIDs alone.
Do not repeat this launch unchanged without evidence of a stable default-service
blank control on a headless host. These attempts did not verify saved colors;
see the later successful control above.
[First run](evidence/2026-12-11T19-12-56-566Z-docx-html-qualification.json) ·
[Retry](evidence/2026-12-11T19-24-02-699Z-docx-html-qualification.json) ·
[First cleanup](evidence/2026-12-11T19-23-25-041Z-docx-table-style-owned-recovery.json) ·
[Retry cleanup](evidence/2026-12-11T19-27-34-076Z-docx-table-style-owned-recovery.json).

## MP3 and ADTS AAC report leading ID3 declarations

The source inspector now distinguishes common text from declared attached art
in the first plain ID3v2.3/v2.4 tag, using only bounded header reads. Headless
Chrome 159 on `c41789c1` showed exact source-panel signals for two real
MP3s (4,284 B read each) and one ADTS AAC (274 B). Independent probing
confirmed the title in all three and the PNG on both MP3s. No ID3 frame
payload was read; all owned fixtures and browser data removed.
The first harness run stopped before browser launch on a test-only slice
stub, then passed unchanged production code after the harness fix.
This is source disclosure, not a change to destination metadata retention.
[Corrected proof](evidence/2026-12-11T19-01-42-041Z-leading-audio-id3-declarations.json).

## Borrowed MKV writes: no repeatable speed or peak-memory gain

On `6aa2df3e`, four fresh normal-service Brave trials ordered
copy/borrow/borrow/copy used one 142,615,516 B input and the same unshared
JSPI core, page, worker, destination contract and reader. All four
142,687,663 B MP4s matched the independent full-content oracle and were
deleted; each borrow transferred every byte without the app-owned copy.
Candidate time went **2.486→2.584 s** (+3.9%) and **4.842→2.022 s**
(−58.2%). Whole-tree conversion peaks went **+0.461 / −31.637 MiB**.
Cleanup was lower in both pairs (−14.707 / −3.465 MiB), but that does not
establish a repeatable speed or peak-memory benefit. Cache state was
not controlled. All arms stayed under the unchanged 250/96 MiB gates.

Keep the copying writer as default. Do not repeat this exact experiment
or advance borrowed writes to 5.35 GB solely on these results. No scale
or release claim; the large-file failed gates remain open.
[Comparison and native archives](evidence/2026-12-11T18-46-13-139Z-mkv-unshared-borrow-write-ab.json).

## Private borrowed MKV writer: exact small recovery

On `6aa2df3e` with authenticated unshared JSPI and normal-service headless
Brave, the small borrowed writer produced three exact 11,894,121 B MP4s.
All bytes went through borrowed views without the app-owned copy. Full
packet/decoded-content checks, cancellation after 10,907,600 B, injected
write rejection and both recoveries passed. Whole tree **216.281 MiB**;
cleanup **72.926 MiB**. All owned data removed, 27 observed births gone
(one PID was reused and left untouched), original unchanged. This does not
establish OS zero-copy, memory savings, speed, large scale or release.
[Recovery proof](evidence/2026-12-11T18-43-25-902Z-mkv-unshared-borrow-small.json).

## Private MKV native candidate: unshared JSPI

Existing direct MKV Wasm uses shared memory even with no codec helper pool.
The direct writer copies each native view to an unshared slot before writing
it. Rather than repeat the failed input-window or large-file runs, prepare a
distinct private core that recompiles FFmpeg without pthreads and retains the
same JSPI suspension, Matroska/MP4 components, H.264 probe decoder, wrapper,
24–64 MiB declared memory bounds, and 1 MiB maximum write.

[Hosted run 48770883256](https://github.com/tanishqbaweja/fileconverter/actions/runs/48770883256)
on `e9daa04b` passed exact ten-artifact reproduction, unchanged component
configuration and native entry point, the actual unshared Wasm declaration,
artifact upload and runner cleanup. No media was sent to CI. Unshared
Wasm is 1,883,656 B versus the matched shared JSPI build's 1,943,341 B
(code size only); both declare 24–64 MiB. The archive expires after one day.

Normal-service headless Brave 159.1.101.63 on `b3b2507b` fetched the
authenticated code through the real private loopback URLs. With the
**unchanged** copying writer it produced three exact 11,894,121 B MP4s
from the 11,887,449 B HEVC/AAC test source. Independent full packets,
timing, video decode and PCM, payload cancel and injected write fault all
passed. Actual Wasm was 24 MiB; only the four-byte cancellation flag was
shared. Whole-tree **196.324 MiB** over settled blank (274/0 samples);
cleanup **67.914 MiB** over loaded idle. All owned scratch and 30 observed
browser processes cleared; the protected source was unchanged.
[Browser and build evidence](evidence/2026-12-11T11-27-06-345Z-mkv-hevc-header-core-production-static-small.json).

The matched experiment is recorded above. The small result gives no
matched speed or memory change, native picker, large-file acceptance or
public promotion. Do not rerun this unchanged control solely to recreate evidence.

## Private DOCX-to-HTML preserves solid direct table backgrounds

Direct table defaults, row exceptions and cell overrides (including clears)
now color only the affected HTML cells. Nested tables resolve independently;
a merged cell keeps its anchor color and reports differing continuation
shading. Conditional table styles, Word's exact fill geometry, patterns,
and list-marker backgrounds remain open.

Headless Chrome 159 on `2424973a` saved four byte-identical 217,007 B HTML
files from a 37,731 B DOCX. The independent parser verified seven cell
backgrounds/clears, nested content, and the five-byte span patch after a flush;
all 13 altered controls were rejected. Cancellation and write-fault recovery
passed. Whole-tree peak **98.617 MiB** and worst per-job cleanup **33.363 MiB**.
A birth census resolved one reused PID without targeting it; all owned
browser births and server were gone, scratch removed, original unchanged.
No scaling, native picker, speed or public qualification.
[Browser evidence](evidence/2026-12-11T11-01-47-136Z-docx-html-qualification.json).

## Private DOCX-to-HTML preserves paragraph and heading backgrounds

Solid paragraph shading now stays on the HTML paragraph or heading
block, combined with semantic heading and alignment properties.
Defaults, paragraph styles, theme/RGB and explicit clears are
supported; inline shading and highlighting remain independent.
Patterned/automatic shading, Word's exact paragraph extents, table
backgrounds and list-marker backgrounds are not claimed.

The first run stopped before browser launch when a negative-test
mutation still expected a span without an inline background. The
corrected current headless Chrome 159 run saved four byte-identical
295,896 B HTML files from the 38,354 B DOCX, verifying six block
and 14 inline cases each, with 27 tampered outputs rejected. Real
cancel, injected write failure, recovery, and the eight-warning cap
passed. Whole-tree peak **86.938 MiB** and worst cleanup **38.805 MiB**.
All generated files/profiles removed, protected original unchanged.
The route remains private; no scale, native picker, or speed claim.
[Preflight stop](evidence/2026-12-11T10-50-42-120Z-docx-html-qualification.json) ·
[Browser evidence](evidence/2026-12-11T10-52-35-127Z-docx-html-qualification.json).

## Private DOCX-to-HTML preserves solid Word run shading

Direct and inherited solid run shading now uses validated RGB or the
bounded package theme. Highlighting wins; an explicit highlight clear
reveals the applicable shading, and a shading clear does not leak
the inherited background. Patterns, automatic shading, and paragraph,
table and list-marker backgrounds remain out.

The first `29d34b33` browser output passed all 14 content checks, but
the new warnings displaced an older limitation from the eight-warning
UI history. Related disclosures are now grouped without increasing the
cap. On `30f2a14c` headless Chrome 159 saved four byte-identical
295,617 B HTML files from a 38,187 B DOCX; the same hash as the pilot.
All 14 segments independently validated; 17 altered outputs rejected.
Real-payload cancel, injected write error and recovery passed. Peak
complete tree **89.027 MiB** above blank; worst completed-job cleanup
**32.656 MiB** above idle. All generated files and profiles removed,
protected original unchanged. No new scaling, manual picker, layout
or public qualification.
[Initial failure](evidence/2026-12-11T10-39-31-374Z-docx-html-qualification.json) ·
[Corrected browser gate](evidence/2026-12-11T10-43-14-425Z-docx-html-qualification.json).

## Known-opacity SVG input still rules out simple split blur passes

Installed Chrome updated to **159.0.8154.58**; these are internally matched
references, not a measurement of a Chrome 158-to-159 change. The twelve
integer-aligned rectangles across input alpha 255/128/64/17 matched the
analytic unfiltered mask at every pixel. Compared with one two-axis
blur, X-then-Y differed at **3,668** pixels (max 1), Y-then-X at
**4,601** (max 2), and multiplying the two single-axis responses at
**3,808** (max 2). Rescaling the opaque result after blur also did not
match any of the three reduced-alpha rectangles' panels. No support
for an exact split-pass or post-blur opacity substitution, even
without fractional source coverage. This does not identify the
browser's numeric implementation. Do not repeat those variants or
change the exact-alpha gate. Keep SVG withheld until a distinct
renderer change is justified; meanwhile advance another audited
fidelity gap. Six reference PNGs and the owned profile were removed.
[Evidence](evidence/2026-12-11T10-31-51-685Z-svg-blur-opacity-reference.json).

## SVG blur survives integer shifts and reflection; half-pixel coverage differs

The isolated reference on `c2c940de` reproduced the earlier sigma-6
Chrome 158 PNG and decoded alpha exactly. With the same filter, one
pixel in X, one in Y, seven in both, reflection about either axis,
and a whole-pixel move of the half-offset shape all matched exactly
over their aligned extents (no clipped nonzero alpha). Averaging the
integer blurred output to predict the half-pixel reference differed at
**19,965** pixels, max **5**. The corresponding unfiltered geometry
already differed from area interpolation at **60** pixels, max **64**;
one expected-64 corner was actually 128. This separates geometric
coverage from blur behavior without claiming one explains the other.
Do not add an origin/direction correction or fit a new kernel to this
single reference. The remaining integer-edge mismatch needs a distinct
known-opacity/shape control or a supported renderer change; retain
the previous exact-alpha and 250 MiB failures. No production converter
or owed memory/fidelity gate ran. All ten reference PNGs and the
owned headless profile were removed.
[Reference and exact comparison](evidence/2026-12-11T06-49-04-586Z-svg-blur-phase-reference.json).

## The 8 MiB MKV reader is not an optimization

Four fresh normal Brave JSPI sessions on `ec25b8ee` ran tail/window/window/tail
on the exact 142,615,516-byte source and verified the identical
142,687,663-byte MP4 against the earlier full content oracle. Both window
runs exercised 17 boundary reopens and released all 18 readers. The
window increased whole-tree conversion peaks in **both** orders:
**+21.914 / +17.031 MiB**. Cleanup was **−11.813 / −0.039 MiB** relative
to tail, and timings went in opposite directions: **4.196→1.556 s** and
**1.077→1.133 s**. All runs passed the diagnostic caps; that is not a
repeatable speed win or enough large-file headroom. Do not adopt the
windowed reader, retest it unchanged, or advance it to 5.35 GB.
The code stays behind a localhost-only qualification flag; the default
and public routes are unchanged. Keep the large-MKV row open and resume
a separate audited release blocker unless a distinct native/renderer
change is backed by evidence.
[Comparison and raw archives](evidence/2026-12-11T06-39-30-341Z-mkv-hevc-header-core-production-static-suspension-input-window-ab.json).

## MKV writer finalization alone did not reproduce the browser-root growth

The same production writer handled identical **256 MiB** synthetic writes
in two fresh normal-service headless Brave sessions, with no selected
source or media engine. The committed output matched the independent
whole-file SHA-256; abort left zero published bytes. From the stable
pre-finalization to post-finalization endpoints, the same browser root
changed by **+0.004 MiB** on commit and **+7.621 MiB** on abort. Unlink
changed it by **−0.285 / −0.035 MiB**. Whole-tree peaks across the complete
control windows were **80.625 / 67.055 MiB**; cleanup was **−3.285 /
18.918 MiB** above the respective loaded idles. This rules out this
write-only workload as a reproduction, not an input/output interaction
or transient shorter than native sampling. No promotion or speed claim.
Next compare an explicitly bounded physical source-stream extent with
the current tail-to-EOF BYOB source (same per-read bounds and writer).
Reject any content/speed regression or absent cleanup improvement; avoid
another output-only test or an unchanged multi-gigabyte rerun.
[Writer-control evidence](evidence/2026-12-11T06-29-31-284Z-mkv-io-finalization-controls.json).

## MKV cleanup: source removal did not release the browser-root memory

Joining the previously retained role census to both raw endpoints by PID
and birth identifies the **+64.516 MiB** child in the failed JSPI run as a
renderer, not a newly born process. The browser root gained **48.301 MiB**.

A distinct single headless Brave trace on `2f684754` produced the exact
same 142,687,663-byte MP4. The conversion worker exited before cleanup.
The active peak was **133.566 MiB** and normal cleanup **76.563 MiB**: this
did **not** reproduce the previous 120.406 MiB failure. After the original
gate was frozen, retention above loaded idle was **92.008 MiB** during an
idle hold, **83.992 MiB** after normal Remove, and **54.551 MiB** after
navigating away. The same renderer dropped 10.895 MiB after Remove while
the browser root barely changed; the largest drop after navigation was
the already-running GPU process (35.090 MiB). These are sequential
observations, not causation. Navigation is not a proposed workflow or
an accepted cleanup fix. No large rerun or speed claim. Next, isolate
the browser-root growth around backing-file commit/removal and sample
post-close phases without a JSPI/production-route retest or service changes.
[Trace and raw archive](evidence/2026-12-11T06-20-00-344Z-mkv-hevc-header-core-production-static-suspension-cleanup.json).

## Sustained MKV: the second JSPI session failed cleanup memory

On `8f7cbc8f` the corrected headless Brave series ran A/B/B, then skipped
the final A when B failed. All three 142,687,663-byte MP4s matched the first
independently structure/packet/clock/full-decode-verified output. The
measured conversion-window peaks were **179.117 / 164.223 / 212.797 MiB**
over the respective stable blanks; elapsed was **6.618 / 5.672 / 8.462 s**.
No paired speed or memory benefit was established. Cleanup was **39.465 /
61.281 / 120.406 MiB** above idle: the final value exceeds the unchanged
96 MiB limit. The loaded and cleanup endpoint samples have identical
process births; a Brave renderer (matched separately by birth) grew
64.516 MiB and the browser root grew 48.301 MiB. This is role localization,
not an allocator or JSPI causation claim. All three outputs, owned scratch and owned births
were removed; one reused PID was reconciled by birth, not treated as
the owned browser process. Protected original remained byte-exact.
Keep JSPI private and do not advance to 5.35 GB or repeat this unchanged
series. First bind the cleanup growth to process roles and input/output
resource lifetime using a distinct diagnostic, with all services counted.
[Evidence](evidence/2026-12-11T06-07-34-734Z-mkv-hevc-header-core-production-static-suspension-ab.json).

## First sustained MKV comparison exposed a harness error

On `f383a74f`, the first Asyncify and JSPI conversions both completed on
the same 142,615,516-byte HEVC/AAC input. Their independently verified
142,687,663-byte MP4s matched byte-for-byte. The harness then incorrectly
entered an older intercepted-Wasm cancellation branch that cannot run on
this static route. Neither arm qualified and the reverse-order pair was
skipped. No speed, comparative memory, or scale decision. Both browser
runtimes and all owned generated data were removed; `test.mkv` was exact.
The corrected harness schedules exactly one success job per fresh arm and
reports matching conversion-only memory intervals without dropping the
broader full-tree stop and cleanup gates.
[Failed-run receipt](evidence/2026-12-11T05-58-12-856Z-mkv-hevc-header-core-production-static-suspension-ab.json).

## Private MKV JSPI passed the small Brave gate

[Hosted run 48721850960](https://github.com/tanishqbaweja/fileconverter/actions/runs/48721850960)
on `dcc56fe7` verified workflow Node 24.7.0 after the SDK PATH change,
matched all ten Asyncify control artifacts and linked the separate JSPI
variant. Wasm size **2,402,953 → 1,943,341 B** (19.1% smaller) with the
same entrypoint signature and shared imported memory declaration. That
does not measure renderer memory or speed. Hosted cleanup passed.

The authenticated private package passed the real, normal-service headless
Brave gate. Three independently validated 11,894,121 B MP4s had identical
SHA-256. The harness cancelled after 7,995,819 B of actual output, injected
a first-write error, then verified both recoveries. Each of five source
readers was released. Whole-tree **210.645 MiB** over blank and **56.887 MiB**
cleanup over loaded idle, 318 valid active samples and none unavailable.
All 40 observed PIDs exited without force; every new generated file, test
profile, staged package and local artifact download was removed. No
forbidden requests, protected original unchanged.

The current converter page/worker/inspector match the earlier Asyncify
control, but sessions and timing conditions were not matched. No memory
reduction, speedup, large-file, manual picker or public claim. Preserve
the prior failures; first compare identical sustained input and destination
under matched browser/machine conditions, then justify scaling if both
quality and memory clear.
[Build receipt](evidence/2026-12-11-mkv-jspi-native-build.json) ·
[Browser receipt](evidence/2026-12-11T05-45-46-665Z-mkv-hevc-header-core-production-static-small.json).

## Corrected MKV: pin the JSPI helper to the workflow Node

The private direct core currently uses Asyncify for browser I/O. A prior
matched private VPX experiment supports measuring JSPI, but its memory
result does not transfer to MKV. The new hosted recipe compiles the exact
corrected native sources once and links the original and JSPI variants from
those libraries. The comparison refuses a changed control artifact,
entrypoint signature, memory declaration or source configuration. Only
the private linker flags for suspension (and its scratch path) differ.

No public or private browser runtime is switched by the build job. No test
media is sent and no Docker is used. Browser correctness, memory, repeat
and speed gates still need actual matched evidence before considering
this candidate. [Workflow](.github/workflows/mkv-jspi-candidate.yml).

Hosted [run 48720565467](https://github.com/tanishqbaweja/fileconverter/actions/runs/48720565467)
on `497042e1` failed after the control link and before the JSPI link. The
helper inherited the SDK Node 22.16.0 on `PATH` and could not import a
repository `.ts` dependency. Owned cleanup passed and GitHub lists zero
artifacts. The repair passes the workflow Node 24.7.0 by absolute path
and checks it after the SDK changes `PATH` but before compiling.
`cd8d76ee` prepares the private Brave handoff: exact successful job, bounded
and SHA-pinned archive, checked ABI/declared memory, real static delivery
with no response rewriting, then the existing quality/cancel/fault gates.
Nine focused guard and regression checks passed after the repair.
No candidate artifact or browser evidence from the first run.

## Private MKV reader now releases before destination finalization

On exact `59645812`, installed normal-service headless Brave observed one
BYOB input reader opened and released per job, including after real-payload
cancellation and injected destination rejection. Three completed
11,894,121 B MP4s were independently validated and byte-identical. No new
reader or upload dependency; Wasm, format selection and I/O caps unchanged.

The original whole tree peaked at **217.496 MiB**; cleanup at **75.797 MiB**
above loaded idle. Offline replay assigned the peak to job 5's native
call, with one observed conversion worker and a 157.059 MiB same-birth
renderer. All 270 active samples valid. The shorter release sub-windows
had no whole samples, so `null` is not zero. Phase timings leave the
original gate unchanged; no claim of a memory or speed improvement.

All eight observed conversion-worker targets and 21 observed processes
exited; no forced browser stop, forbidden requests or new scratch left.
Protected original size and SHA matched. Retain this as a private cleanup
fix only; the 5.35 GB prerequisite and native renderer allocation remain
open. Do not start a large repeat solely because the reader now closes.
[Brave receipt](evidence/2026-12-10T21-59-12-579Z-mkv-hevc-header-core-production-static-small.json)
· [Phase replay](evidence/2026-12-10T21-59-12-579Z-mkv-hevc-header-core-production-static-small-input-lifecycle-replay.json).

## Bounded file I/O alone did not reproduce the MKV renderer spike

Three fresh normal-service headless Brave sessions used the same 256 MiB
synthetic source/cadence with read-only, write-only and byte-copy controls.
Reads used a persistent 256 KiB BYOB request; writes used the unchanged
production direct writer and one awaited 1 MiB write. No converter UI,
FFmpeg or Wasm. Both write arms matched every output byte by independent
SHA-256; disposable files and profiles were removed.

Whole-tree peaks above blank: **92.922 / 35.102 / 58.809 MiB**. Above
loaded idle: **66.512 / 8.145 / 37.266 MiB**. The same browser root grew
59.176 / 1.906 / 28.961 MiB from the last loaded-idle sample to each tree
peak. Largest classified renderer anywhere in the active windows stayed
below 34 MiB, versus 162.328 MiB at the real large Brave failure peak.
The old write-only suspicion is not supported in this bounded control.
One fresh session per arm and differing baselines do not establish causal
savings or exclude sustained I/O effects in the full converter. Keep the
gate unchanged and focus next on the production worker/native path's
renderer allocation rather than changing the writer on this evidence.

219 valid active samples, no missing; no blocked page requests or forced
stops. No conversion, `test.mkv` access, public claim, or speed benchmark.
The first attempt stopped before I/O at the client file-transfer size guard;
native local-path selection fixed it without a data transfer.
[Controls](evidence/2026-12-10T21-48-34-810Z-mkv-io-allocation-controls.json)
· [First attempt](evidence/2026-12-10T21-46-55-719Z-mkv-io-allocation-controls.json).

## Progress render isolation verified, withheld after Brave memory failure

Matched production Chrome diagnostic: the same 32 synthetic progress
messages produced identical phase, bytes and percent in both builds. The
full converter rendered **32 → 0 times**. Worker starts were held, so that
diagnostic performed no conversion and proves no memory or speed saving.

The separate real Brave recovery run on `c7b10f30` used the same worker,
inspector and native core as the previous small Brave control. Three valid
MP4s matched by SHA, and cancellation, write rejection and both recoveries
worked. Whole-tree memory still peaked at **271.676 MiB** above the original
blank (180 valid, zero unavailable); the matched renderer was 176.496 MiB
at peak. The two independent sessions' blank values differed (254.188 vs.
209.867 MiB), so this does not establish that the UI change caused the
memory difference. Do not rebase either session or claim a speedup.

The candidate was reverted from the active build and remains reproducible
at `157db291`/`c7b10f30`. The rebuilt page, worker and inspector match the
prior pins exactly; 18 focused archive/regression checks passed. No new
large run. All owned scratch and 25 observed
Brave PIDs gone, no forced browser stop or forbidden app traffic; protected
input unchanged. Next distinguish worker/native I/O allocation from the
measured renderer total before another large trial.
[Render diagnostic](evidence/2026-12-10T21-35-50-593Z-progress-render-isolation.json)
· [Real Brave receipt](evidence/2026-12-10T21-36-56-051Z-mkv-hevc-header-core-production-static-small.json).

## Brave 5.35 GB repeat gate failed on job 1

Exact `dbd28fd9`, normal-service headless installed Brave, authentic served
worker/core and unchanged **250 MiB** full-tree limit. First over-limit
sample at 94.575 s; peak **307.496 MiB** at 94.904 s. The real packet-copy
job cancelled after 3,590,741,961 B of partial output; zero completed outputs,
no 3+1 acceptance, and no completed-job cleanup measurement. Independent
replay: 1,098 native rows, 889 valid active and zero unavailable.

A birth-matched renderer was 16.926 MiB at last blank, 47.887 MiB at last
loaded-idle, and 162.328 MiB at the whole-tree peak. A different child
first appeared at 94.467 s and contributed 73.555 MiB at peak; it did not
match the later census and its role is unknown. Before the new birth, the
whole tree had already reached 249.746 MiB. These are diagnostics; no bytes
are excluded. A same-load candidate needs at least 57.496 MiB less at the
peak, more than the observed 24 MiB Wasm allocation. Do not replay this
topology unchanged, assume the unknown child is the same service as Edge's,
or adopt a larger buffer. A distinct renderer-memory recovery is still needed.

All newly owned media/profile/server removed, all 33 observed PIDs exited
without forced termination, no forbidden app traffic, protected input
unchanged. The small Brave success below remains valid at its own size.
[Receipt](evidence/2026-12-10T21-22-11-971Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json)
· [HTML](evidence/2026-12-10T21-22-11-971Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
· [CSV](evidence/2026-12-10T21-22-11-971Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.csv).

## Corrected MKV direct recovery passes in installed Brave

Exact `4ba3c5b2`, normal-service headless Brave pin `159.1.101.63`.
Actual served production worker/core returned three byte-identical
11,894,121 B MP4s with independent content validation, survived cancellation
after 14,930,949 B and a rejected first write, and completed both recovery
jobs. Whole-tree peak **215.824 MiB** above settled blank, cleanup
**74.766 MiB** above loaded idle; 235 valid active samples and one
unavailable. All 20 observed PIDs exited without forced termination;
generated media/profile/server removed, protected original unchanged.

The 5.35 GB 3+1 Brave mode requires this exact small receipt, installed
binary and build/native/worker/inspector bindings before generating the
large fixture. This small result does not supersede the Chrome
or Edge failures, certify the native picker, or reopen the public route.
31 targeted offline checks passed, including raw memory replay and stale
receipt rejection. [Receipt](evidence/2026-12-10T21-17-05-337Z-mkv-hevc-header-core-production-static-small.json).

## AIFF source inspection identifies declared ID3 text and artwork

Fresh production build `5b1bd6ad`, normal headless Chrome, real AIFF/ID3v2.3
and AIFC/ID3v2.4 inputs. Independent probing confirmed PCM, a Unicode title
and the attached PNG. The source worker/UI reported the declaration types
without reading the values or decoding the artwork: 122/134 bytes total
respectively, no read over 22 bytes, and no audio or frame payload reads.
Both inputs were unchanged and the generated inputs, browser runtime and
server were removed; 13 app requests, none forbidden. Build, TypeScript,
affected lint and 40 focused tests passed.

Only the first plain ID3v2.3/v2.4 tag and its first 64 frame headers are
inspected. This is source disclosure only. No conversion, writer behavior,
public profile, or production memory limit was requalified; the broader
AIFF writer's 260.723 MiB direct result remains a hold.
[Receipt](evidence/2026-12-10T21-13-28-619Z-aiff-id3-declarations.json).

## Isolated SVG blur still differs from symmetric numeric models

Three new reference-only controls isolate horizontal, vertical and two-axis
sigma-6 SourceAlpha before offset, flood opacity, merge or mask. Fresh
headless Chrome 158 reference compared against all 518,400 alpha values per
control. The [Filter Effects three-box model](https://www.w3.org/TR/filter-effects-1/#feGaussianBlurElement)
misses at least 39,405 two-axis pixels (max error 9); normalized sampled
Gaussian does better, but its best run still misses 18,991 (max error 3).

At an integer rectangle edge, X and Y step responses differ in 26 of 41
samples. Horizontal mirrored pairs deviate by up to 5 alpha units from
the complement expected for a centered symmetric convolution; vertical
deviation is at most 1. The two-axis case reproduces both center traces.
Offset/flood/merge cannot explain this isolated difference. Actual internal
browser sampling path is not proven; test edge placement and reflection next
before adopting another kernel. No renderer conversion, relaxed thresholds,
new runtime qualification or unchanged big rerun. Owned reference browser
and three files removed. [Receipt](evidence/2026-12-10T21-02-31-699Z-svg-blur-kernel-reference.json).

## Private SVG blur candidate uses less workspace on the compiled host gate

Preserved vertical/horizontal kernels and full zero halo use one padded
raster plus bounded stripe/row scratch, with the old guarded fallback for
non-winning shapes. Actual compiled comparisons matched all RGBA bytes
across 4,032 configurations. The 3000×224 synthetic control uses **3.30 MB
vs. 6.47 MB** of explicit temporary payload. Six matched timings per arm
gave **33.727 vs. 48.606 ms** median on the host kernel, not in Chrome.

No candidate Wasm built or browser started. The unchanged kernel math
does not resolve the original exact-alpha mismatch; no memory-budget or
speed promotion. Use the isolated reference only with a distinct renderer
fidelity change; do not replay the old candidate unchanged.
[Receipt](evidence/2026-12-10T20-56-45-447Z-svg-blur-stripe-kernel.json).

## SVG reference workload can now exit before converter measurement

Two fresh headless Chrome 158.0.8127.108 roots generated each of the
three 960×540 independent Canvas2D references with identical PNG and
decoded RGBA hashes. All also matched the earlier Chrome 156 reference
PNGs byte-for-byte, including the alpha histograms. Both profiles and all
six reference PNGs were removed; 18/17 observed PIDs absent before each
reference consumer, without forced termination or page network requests.

This verified only the reference, not any converter change. For a new
renderer candidate, use the isolated reference helper before starting the
measured converter. Keep the original exact-alpha/SSIM gates and count
the complete new converter tree against the same blank formula. The
earlier 265.445 MiB and exact-alpha failures are not superseded.
[Receipt](evidence/2026-12-10T20-49-57-487Z-svg-isolated-references.json).

## Media progress now separates actual reads from playback time

The FFmpeg bridge used to translate a packet timestamp into invented input
bytes, so the Read counter could jump and then fall back when real reads
resumed. On `5115fa8c`, Read and Throughput use measured bridge bytes (including
rereads); percentages and estimated remaining time use the observed timeline.
Missing/inconsistent clocks leave the ETA unavailable, and only a completed save
gets 100%. No native codec, I/O buffering or memory cap changed.

66 focused Node checks, lint, TypeScript and production build passed. The
targeted headless VP9 production test converted online and offline, checked
WebM headers, measured reads and 100% after save. Owned runtime/server removed;
protected `test.mkv` unchanged. No large stress, speedup or broad browser claim.
[Receipt](evidence/2026-12-10-media-progress-regression.json).

## Private DOCX-to-HTML preserves Word run highlighting

Document defaults, paragraph and character style inheritance, and direct
run properties retain fixed-palette highlighting and explicit clears. Source
CSS is never copied. General shading and list-marker highlighting remain out.
Exact `5101b2da`, normal-service headless Chrome 158: 38,057 B DOCX to
four identical 295,642 B HTML outputs. Independent parser checked all 14
segments and rejected 14 modified HTML controls. Real-payload cancellation,
injected write failure and same-session recovery passed. Whole tree
**111.531 MiB** above blank, **14.434 MiB** worst completed-job cleanup
above loaded idle; 404 valid active samples, none unavailable.

Generated files and new profile removed. All 45 observed browser PIDs
and the server absent after teardown (owned-root termination was attempted
after its identity matched). No forbidden requests; `test.mkv` unchanged.
No new scaling, native picker, broad layout, speed or public claim.
[Receipt](evidence/2026-12-10T19-32-39-470Z-docx-html-qualification.json).

## Normal-service Edge 5.35 GB repeat failed on job 1

The bounded version lookup cleared preparation and the genuine browser
packet-copy job ran. At 158.743 s the complete Edge tree went over the
250 MiB cap; it peaked at **303.039 MiB** at 159.616 s. The harness cancelled
at about 3.79 GB written; **no complete output was validated**, so none of
the required 3+1 jobs count. Independent replay uses the complete native
samples: 1,337 valid and three unavailable during conversion.

A later census matched the same model-service process birth, **199.145 MiB**
at the whole-tree peak. Before its first active sample the whole-tree
peak was 184.820 MiB. This does not establish the service trigger or
permit subtracting it. The normal Chrome failures stand too. A same-load
candidate needs a real basis for recovering more than the observed
53.039 MiB overage; the observed 24 MiB Wasm allocation alone cannot do it.
Do not replay the same large job or try to dodge the service by launch timing.

The new owned fixture, partial output and browser runtime were removed;
all 40 observed PIDs and the server went away without forced termination.
No forbidden app requests and no change to `test.mkv`. No loaded-idle recovery
measurement for the aborted job; teardown is not that measurement.
[Raw receipt](evidence/2026-12-10T06-22-54-926Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json)
· [HTML](evidence/2026-12-10T06-22-54-926Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
· [CSV](evidence/2026-12-10T06-22-54-926Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.csv).

## Release closeout checklist (still HOLD)

These are the 15 open audit rows, grouped by what clears them. This is
a work queue, not a change to acceptance or a finish date.

- **Memory and speed — P-05/P-06/P-08, A-08/A-09, M-03/M-09, T-07.**
  Continue the required private MKV/SVG/CPU-fallback work only on distinct,
  measured candidates; preserve every process and the original blank.
  Require accepted full output, applicable same-session and cold repeats,
  near-10 GB evidence, bounded I/O and recovery; compare speed only on
  matched tests that pass. Do not republish on a small or partial result.
- **Formats and fidelity — P-04, M-04/M-08, N-05/N-08.** For each
  outstanding combination in the audit, implement and independently
  qualify it, or record an exact unsupported profile with measured or
  otherwise defensible grounds. Withheld and private do not mean done.
- **Installed browsers and manual sign-off — U-05, T-06.** Existing
  scoped headless and historical headed receipts stay intact. A human-led
  [native Save check](README.md#native-destination-sign-off) and broader
  applicable current-flow checks are still open. No unattended visible
  runs; certify only what was actually observed on each browser.
- **Final integration gate — after fixes.** Run build, lint, TypeScript,
  unit, browser, privacy/offline, validator, reproducibility, cleanup and
  registry checks on the final candidate. Prior green CI belongs to its
  tested revision and scope; do not rerun it in place of a known gap.

## Normal Edge 5.35 GB repeat preflight passed

The Edge repeat mode now requires its own clean small receipt and the
same installed browser binaries, built app, conversion worker, media
inspector and authenticated native core before allocating large scratch.
31 focused tests and a read-only live preflight passed; 18 GiB of
workspace headroom was required and verified. The test stays at three
same-session jobs plus one fresh session, 250 MiB above unchanged blank
and 96 MiB cleanup. Preflight generated nothing and does not count as
browser or large-file acceptance.
[Exact preflight](evidence/2026-12-10-edge-5gb-repeat-preflight.json).

The [first scale attempt](evidence/2026-12-10T06-19-30-135Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json)
stopped on an unavailable Windows launcher-version query with zero
browser arms and no generated fixture. Protected size and hash match.
An independent recheck found the original installed pin, so the next
attempt uses a 15-second deadline only for that read-only Edge scale
lookup and retains structured process errors. No version/identity
comparisons or conversion limits changed.

## New installed-Edge small MKV prerequisite passed

Exact `a950144a`, normal-service headless Edge 158.0.4370.61, real
11,887,449 B source. Three independently validated, byte-identical MP4
packet-copy outputs; one positive-payload cancellation and one injected
write error, both followed by recovery. **113.914 MiB** above original
settled blank, **−18.102 MiB** cleanup versus loaded idle; all 267
active samples independently replayed with full-tree sums. No forbidden
requests; `test.mkv` size and SHA-256 unchanged.

After graceful close, none of the 34 observed browser PIDs remained;
no forced termination. Post-disconnect census empty, server absent, and the new
profile, fixtures and outputs removed. The older failed Edge run and
its separately retained folder are unchanged. The separately bound 5.35 GB
normal-Edge repeat requires an actual test. No small-run scale,
speed, OS Save dialog or public acceptance.
[Exact Edge and hosted Save-guard receipt](evidence/2026-12-10-edge-small-and-save-guard.json).

## Stale Save results no longer follow a changed selection

Destination selections and conversion starts now verify that the same
input, format and picker attempt are still current after asynchronous
browser checks. A late picker response cannot attach to a new selection,
and a completed earlier preflight cannot start writing after the user has
changed it. 60 focused tests, TypeScript and affected lint passed.
[Hosted run 48484966325](https://github.com/tanishqbaweja/fileconverter/actions/runs/48484966325)
passed 25/25 including all three delayed-result cases, a fresh build,
default package and owned cleanup. No new full functional matrix or
native dialog coverage on this commit.

## Exact automated regression passed; release remains HOLD

[Hosted run 48482276595](https://github.com/tanishqbaweja/fileconverter/actions/runs/48482276595)
on `97e4f295` passed all six selected jobs: **966 conversion/validator
cases**, **22 privacy/offline/hosting cases**, 3,118 portable unit passes
with four skips, lint, TypeScript, build, both package audits and owned
cleanup. The original media fallback failure and all four deterministic
ordering controls passed in the same full media suite. All six compact
browser result artifacts were authenticated. The default 93-file /
19-Wasm package omits private SVG; the 11 native engine trees retain
their unchanged source rebuild proofs. No fresh rebuild or full Windows
stress was selected.

The subsequent SVG audit and native Save verifier did not change this
runtime; the later stale-Save guard does and has focused verification.
Do not rerun unchanged scopes unnecessarily. The native Save
dialog and selected second location, current Windows whole-tree stress
and cleanup, and remaining compatibility/fidelity requirements are
not cleared by this CI. [Exact receipt](evidence/2026-12-10-hosted-regression-97e4f295.json).

## Native Windows Save sign-off is ready for a human check

The [README procedure](README.md#native-destination-sign-off) uses an exact
CSV fixture, a disposable sentinel, two expected TSV saves, and a read-only
verifier for before/after/cleanup. Its compact receipts omit folder paths;
54 focused tests passed, including rejection of unrelated files, unexpected
bytes, linked files, and an incorrectly labelled second location. The
verifier cannot observe an OS dialog and does not claim one was exercised.
No local browser was launched and no actual second location was accessed.
[Verifier receipt](evidence/2026-12-10-native-destination-verifier.json).

## SVG: retained memory timeline and rounded-alpha model checked offline

Three independent reference pages ran in the same measured Chrome
tree. The original **265.445 MiB** peak came **891 ms after the last
reference closed** and 449 ms after the last Wasm request. The trace
does not prove a cause; no processes or bytes were subtracted. The
original 250 MiB limit and failure stand.

Exact circle-area coverage gives the expected alpha 225 at one corner
(Wasm 207), but predicts 9,792 partial-alpha pixels versus 8,064 in the
browser reference. It is not an exact replacement. The no-filter
rounded and square-filtered fidelity failures remain separate.
13 focused checks passed; no new browser or converted file. For a
distinct next candidate, prepare the exact Canvas2D references in
a separate owned same-Chromium process, then verify its cleanup
before measuring the fresh converter tree.
[Offline replay](evidence/2026-12-10-svg-reference-window-replay.json).

## Local portable gate is green

All 143 focused tests and all 3,121 portable tests passed (822 files;
165 prerequisite-bound files were not run).
Historical SVG and privacy checks now read SHA-256-pinned Git sources,
not newer suite files. Vite rebuilt the historical 1,765-byte writer
in memory with the exact archived digest; the current-build gate
still reads and verifies its own writer bytes. No browser or conversion
ran for this repair, and the already-failed hosted run remains failed.
The media fallback selection and fresh hosted privacy/package checks
are separate. [Local receipt](evidence/2026-12-10-historical-portable-recovery.json).

[Hosted recovery 48480990900](https://github.com/tanishqbaweja/fileconverter/actions/runs/48480990900)
on `1c950602` passed 3,117 portable cases (4 skips), all 22
privacy/offline/hosting cases, build/lint/TypeScript, 93-file / 19-Wasm
default package validation and owned cleanup. It did not select the
conversion matrix or rebuild engines and predates the planner change.

## Media planner timing regression reproduced and fixed

The UI derives the compatible route from the latest requested format
and the bounded inspection for the same file. Finishing inspection
after a selection no longer skips compatibility routing; explicit
codec routes and the separate batch behavior remain intact. Registry,
accepted limits, browser I/O, and encoders are unchanged. TypeScript,
lint, 98 focused tests and all 3,122 portable tests passed locally.
The unchanged-converter
[baseline](https://github.com/tanishqbaweja/fileconverter/actions/runs/48481505834)
reproduced both early-choice failures while both controls passed.
The [repaired build check](https://github.com/tanishqbaweja/fileconverter/actions/runs/48481814683)
passed all four unchanged cases (11.7 s) with owned cleanup. This
verifies planning, not a new conversion or the final whole matrix.
[Comparison receipt](evidence/2026-12-10-media-planner-ordering.json).

## Release candidate `5ec2900f`: HOLD

The exact pushed candidate passes both public-evidence audits: all 402
public profiles have retained three-run and published-maximum records, with
no public non-passing profile or PDF entry. The 11 default-release native
engine trees (93 files / 19 Wasm) match the previous non-Docker source
rebuild proofs byte for byte. This does not requalify Windows stress or
turn the local-only SVG package copy into a source-reproducible release engine.

[Exact-candidate hosted run 48443210403](https://github.com/tanishqbaweja/fileconverter/actions/runs/48443210403)
selects lint, TypeScript, build, portable units, privacy/offline, all five
independent conversion suites, package audits and owned cleanup. It
finished with **961/962 browser cases passing**; the media test failed
to switch from incompatible MP4 copy to certified encoding. Lint,
TypeScript, build and owned CI cleanup passed. Portable units were
3,066 passed / 47 failed / 4 skipped, blocking privacy/offline and the
default-release package checks. Of the 47 failures, 45 were historical
pin mismatches and two were stale contract assertions. No fresh engine
rebuilds were selected.
See the [candidate receipt](evidence/2026-12-10-release-candidate-gates-5ec2900f.json)
for the recorded run state and scope.

Decision order: (1) repair the recorded CI failures and verify only the affected checks;
(2) complete the [human-led native Save and second-location check](README.md#native-destination-sign-off);
(3) resolve the owned Edge scratch and establish clean small recovery
before another Edge scale test; (4) reconcile every still-partial
requirement against actual evidence. The corrected lossless MKV route,
private full-original VP9 specialist and SVG remain withheld. Do not
rerun their unchanged failed experiments or treat withholding as full
goal completion. No release or merge to `main` has been made.

## Earlier Edge small MKV control failed automatic cleanup

Normal-service installed headless Edge 158.0.4370.61 ran five small tests:
three exact MP4 outputs, cancellation after 5.95 MB and injected final-write
rejection, each followed by recovery. Complete-tree increment 75.039 MiB
and cleanup over idle 41.781 MiB; stable limits unchanged. The run's original
status remains failed because the browser exit outlasted the automatic
census. The later check found zero owned processes, and the two generated
media files were removed. Only `work/mkv-static-delivery-8DbTWF` remains
(about 178 MiB, shell-policy removal refusal). The Edge teardown now
gives the observed tree a bounded grace period before a fresh root-birth
check for the forced fallback; a separate post-disconnect census is
still required. 37 focused checks passed, including the unchanged DOCX
evidence pins and corrected Edge selector assertion. The separately
passed new small run above does not change this original failed verdict
or delete its older retained profile.
[Follow-up receipt](evidence/2026-12-10-mkv-edge-small-cleanup-follow-up.json).

## Direct and staged destination startup cleanup

Initialization errors now abort an uncommitted asynchronous stream or
release an opened synchronous private-storage handle before the job
returns the original error and removes owned scratch. The production build,
68 focused tests across two groups, and two headless checks passed: a
staged MPEG-2→OGV final-write failure and a private timed-text direct save.
No new large execution, buffer change or speed claim.
[Receipt](evidence/2026-12-10-destination-startup-cleanup.json).

## Hosted picker privacy and isolated SVG recovery passed

The [focused SVG run 48440180046](https://github.com/tanishqbaweja/fileconverter/actions/runs/48440180046)
passed both cases (12.2 s) on `8073316a`; the release omission check
matched 93 engine files / 19 Wasm and found no private SVG bytes. Owned
cleanup passed. Paired with the unchanged-runtime checks below, all 22
privacy/package browser cases were verified across both runs.
[Recovery receipt](evidence/2026-12-10-hosted-svg-recovery-8073316a.json).

Earlier [privacy run 48439186128](https://github.com/tanishqbaweja/fileconverter/actions/runs/48439186128)
on `d567e089`: 21/22 pass, including private picker cancellation/retry.
The first SVG test timed out after the page never accepted its input; the
trace shows the selection action and the final empty UI. Both SVG tests
passed headlessly after waiting for client readiness and confirming the
selection. Build, Wasm and hosted cleanup passed; that run skipped the
final hosted package omission step, resolved in the newer run above.
[Failure and recovery receipt](evidence/2026-12-10-hosted-privacy-d567e089.json).

## Cached subtitle row optimization rejected

An exact before/after benchmark kept output, reads, writes, and cancellation
unchanged but showed only a small and noisy long-track timing gain plus a
slower short-track median. The production parser was left unchanged; no
browser run or speedup claim. [Receipt](evidence/2026-12-10-timed-text-cached-row-benchmark.json).

## Private timed-text routes can now reach the real picker on loopback

`/?timed-text-picker=1` adds only the matching private MP4/MOV/3GP WebVTT
choice to the normal UI on loopback, without enabling the automatic OPFS
test destination. A headless production MP4 check using an injected picker
preserved the existing sentinel on cancel, then saved the exact selected
track via a real browser handle. The normal offline direct-save regression
also passed. These routes are still private. Use the README protocol for a
human-led native dialog and explicit second-location check.
[Receipt](evidence/2026-12-10-timed-text-picker-qualification.json).

## Shared direct writer startup cleanup passed focused checks

Abort the not-yet-committed destination stream before reporting initial
truncate/writer-acquisition errors to the parent process. Eleven focused unit
checks and the built production CSV→TSV direct path passed, with the latter
running online and offline in installed headless Chrome. The test picker
returned a real OPFS handle; it was not the OS dialog. The README has a
human-led native picker protocol. No large or headed run started.
[Receipt](evidence/2026-12-10-direct-writer-startup-abort.json).

## Latest browser matrix and release engine evidence

[Image-only recovery 48437135824](https://github.com/tanishqbaweja/fileconverter/actions/runs/48437135824)
passed **153/153** on `2c10a2ac` (4.4 minutes of tests). The localhost-only
image qualification package and owned runtime cleanup passed, too. The
other four suites were not repeated; the two recorded runs cover 962 passes
across the same runtime before the later direct writer change. Keep the
receipt boundaries; this does not make private SVG public or clear Windows
memory and native dialog gates.
[Image recovery receipt](evidence/2026-12-10-hosted-image-2c10a2ac.json).

[Run 48419973562](https://github.com/tanishqbaweja/fileconverter/actions/runs/48419973562)
on `3715caf6` passed media-remux (554), streaming (238), audio metadata
(9), and audio destinations (8). Image was 84 passed / 69 failed. Of the
69 failures, 68 came from a wait that permitted idle before conversion
started, and one APNG cancellation lost a race against completion. All five
jobs removed their owned runtimes. The image package check after the failed
suite was skipped. The test-only repair waits for a terminal state and
cancels after real ZIP writes on a larger bounded APNG source. The
successful image-only rerun is recorded above.
[Exact receipt](evidence/2026-12-09-browser-matrix-3715caf6.json).

All 11 default-release native Wasm engine trees (93 files / 19 Wasm) match
successful historical non-Docker source rebuilds byte for byte. The
[provenance receipt](evidence/2026-12-09-release-engine-proof-reuse.json)
pins the exact output trees and historical jobs so unchanged builds need not
be replayed. This was not a fresh aggregate exact-head rebuild. Private SVG
is excluded from the default package; its pinned package copy is not a source
build. Large-video and native picker holds still apply.

## Hosted portable units and separate corrected privacy/package gate passed

[Run `48419115949`](https://github.com/tanishqbaweja/fileconverter/actions/runs/48419115949)
on `52914cdb` passed all 21 privacy/offline/static-hosting checks (44.5 s),
the fresh production build, 93-file/19-Wasm release package, and owned cleanup.
Portable units were not repeated. This separately resolves the stale read
assertion below. [Pass receipt](evidence/2026-12-09-hosted-privacy-52914cdb.json).

[Run `48417393045`](https://github.com/tanishqbaweja/fileconverter/actions/runs/48417393045)
on `f96a93d5` passed 3,103 hosted portable tests with four skips and no failures;
build and Wasm declaration checks passed. Browser result 20/21: the source
panel now reads 1,844 B for MOV, while the old test required 1,784 B. Seven
tracked fixtures independently reproduced the current read totals in production
headless Chrome. The browser assertions now pin MOV/3GP/WebM to the observed
counts with the same caps. The protected input retains a strict 64 KiB bound.
No runtime change, no conversion or protected fixture use in this replay.
The hosted release-omission step did not run; hosted cleanup did pass.

`privacy-verify` reruns only the fresh package/privacy gate; `browser-matrix`
selects all five conversion suites without repeating portable verification.
Normal full CI unchanged. [Run receipt and repair](evidence/2026-12-09-hosted-portable-f96a93d5.json).
See the newer browser matrix checkpoint above. Release remains HOLD.

## Release decision for `2b1fc01e`: HOLD

The `media-options` candidate was 1,187 commits ahead of unchanged `main`,
with no exact-commit hosted checks at audit start. Both retained evidence
audits pass for 402 published profiles (387 exact raw-report pairs, 15 compact
fallbacks). The local package has 93 matching engine files and 19 explicitly
bounded Wasm modules. None of this certifies every profile on the current
build; no deployment or route promotion was performed.

- Exact candidate [portable verification](https://github.com/tanishqbaweja/fileconverter/actions/runs/48260135242)
  failed: production build passed, portable tests emitted 11 archive-source
  assertion failures before runner shutdown, and privacy/package tests were
  skipped. Fixed provenance checks to authenticate exact historical revisions
  and added the missing worker lifecycle contracts. The corrected local
  portable suite passed all 3,107 tests (820 files); 165 private qualification
  files were not run. Next: one hosted check on the repair commit, not a
  replay of the failed SHA. No hosted pass on the repair is claimed yet.
- Large video: keep corrected lossless MKV-to-MP4 and private CPU VP9 withheld.
  The 343.395/380.582 MiB failures still exceed 250 MiB. Only a genuinely
  distinct compliant change plus the original repeat/recovery gates can
  reopen these decisions; do not replay the unchanged runs.
- Final coverage: current full functional/reproduction results and new
  native OS picker/external destination coverage remain open. Historical
  headed samples and recent headless real handles are not interchangeable.

[Exact audit, next evidence, and compact-only route list](evidence/2026-12-09-release-audit-2b1fc01e.json).

## Physical MOV and 3GP subtitle offsets beyond 4 GiB passed

The same production worker extracted an explicitly selected `tx3g` track from
4,570,039,154 B MOV and 4,684,843,683 B 3GP files in separate normal-service
Chrome sessions. An independent atom walk bound the selected track to its
real 64-bit `co64` table; FFprobe verified all 6,144 late cue offsets and
clocks per container. Five exact outputs each, including both recoveries,
matched the decoded cue oracle. For each completion the worker read only
1,911,786 B (MOV) or 1,924,426 B (3GP); no video was re-encoded.
Whole-tree peaks 90.254/116.672 MiB, cleanup 37.969/48.496 MiB worst per
container, 1,867 native rows replayed, zero forbidden app requests. All owned
fixtures, outputs, profiles and processes removed. The original was untouched.
[MOV receipt](evidence/2026-12-08-timed-text-physical-co64-mov-browser.json)
· [3GP receipt and rejected HEVC fixture](evidence/2026-12-09-timed-text-physical-co64-3gp-browser.json).
Do not replay unchanged. Still private: native picker/external destinations,
headed coverage, broader large-browser runs and public routing remain open.

## Private MP4 subtitle export passes in installed Edge, Brave and Opera GX

The same production worker extracted the selected 6,144-cue `tx3g` track
into five oracle-exact WebVTT outputs per browser. Each passed repeated
conversion, real-payload cancellation, write rejection, and both recoveries.
Normal-service full-tree peaks were 157.258 (Edge), 119.875 (Brave) and 60.203
(Opera GX) MiB above their own blank baselines. Cleanup drift stayed at or
below 43.715 MiB; no forbidden requests or owned conversions/profiles remained.
Replayed 2,447 native rows. Opera GX initially aborted app navigation before
any conversion; selecting the single original blank tab from two observed
tabs fixed the driver in a separate run. Nothing was disabled or excluded.
[Matrix and failure receipt](evidence/2026-12-08-timed-text-installed-browser-matrix.json).
MP4-only compatibility, not standard Opera, native picker, headed coverage,
public promotion or a CPU VP9/MKV acceptance change. Do not replay these
small controls unchanged. Larger physical MOV/3GP are covered by the separate
Chrome checkpoint above, not by this installed-browser matrix.

## All four JSON/NDJSON-to-CSV/TSV routes retain exact numeric text

Independent Python oracles checked exact integers, exponents, negative zero,
decimals and nested cells across a 256 KiB boundary. Duplicate top-level keys
are rejected; all four error controls had written 262,144 B and left no output.
Nested duplicates survive as JSON text. Fixed headers and bounded I/O remain.
An equality-checked shortcut cut the exact parser's matched medians from
677.255 to 543.730 ms (NDJSON→CSV) and 951.955 to 877.505 ms (JSON→TSV).
This recovers part of the cost of exactness; it is not a speedup claim against
the old lossy worker. [Exact and timing receipt](evidence/2026-12-08-json-table-compact-projection.json)
· [initial lexical baseline](evidence/2026-12-08-json-table-lexical-baseline.json).

The first 155,451,161 B JSON→TSV run failed cleanup drift at 104.313 MiB
against 96 MiB. After switching array framing to bounded spans, the identical
fixture produced the same 110,131,193 B in 12.668 s, matched all 421 chunks,
peaked at 195.129 MiB above stable blank (116 valid, zero unavailable), and
ended 16.098 MiB under its loaded baseline. No forbidden requests; owned data
and all 36 observed Chrome PIDs were removed. This is one scale regression,
not a repeat qualification or proof of why every byte was retained.
Matched JSON→TSV speed improved independently from 883.955 to 706.475 ms;
JSON→NDJSON exact framing and post-write rejection still pass.
[Final scale](evidence/2026-12-08-json-table-scale-spans.json) ·
[Matched spans](evidence/2026-12-08-json-array-framing-spans.json) ·
[Earlier failure](evidence/2026-12-08-json-table-scale-cleanup-fail.json).
Do not replay the unchanged failed worker or the small exact-number controls.
The newer VP9 specialist below supersedes the earlier 300.871 MiB failure as
the current starting point. Its small recovery gate passed; its full-original
normal-Chrome startup still failed. Do not replay either unchanged.

## JSON ↔ NDJSON no longer rounds or reserializes values

Both directions validate and forward bounded source value text, keeping
numeric lexemes (including huge exponents and negative zero), duplicate
members and escapes. Exact-output and malformed-after-write cleanup passed
in the production browser. In matched compact-input tests, NDJSON-to-JSON
improved 455.010 → 350.790 ms and JSON-to-NDJSON 856.980 → 801.850 ms.
[Matched and exact-value receipt](evidence/2026-12-08-json-reframing.json).

One current NDJSON-to-JSON scale job converted 142,568,890 B to 144,208,895 B
in 5.152 s. All 551 chunks matched the independent oracle, and normal-service
Chrome measured 168.648 MiB full-tree above blank (updater descendants
included, 48 valid / zero unavailable samples). Owned files and processes
were removed. [Scale receipt](evidence/2026-12-08-ndjson-reframing-scale.json).
The separate table-projection numeric gap is closed by the newer checkpoint.
Do not rerun unchanged reframing or table-projection controls for that gap.

## CSV/TSV parser speedup verified with byte-exact outputs

The worker now scans plain text in spans and tracks record size in constant
time. Two matched CSV-to-TSV Chrome tests improved from 515.525 to 291.320 ms
(1.77×, 6 columns) and 1,847.040 to 619.960 ms (2.98×, 64 columns).
All outputs matched the independent standard-library CSV/TSV oracle;
256 KiB reads/writes and one operation in flight are unchanged.
[Matched timing](evidence/2026-12-08-delimited-speed.json).

The exact same candidate converted one 136,375,008 B source to a real owned
file handle in 9.414 s. Normal-service headless Chrome peaked at 125.465 MiB
above stable blank (87 valid, zero unavailable); output matched all 521
oracle chunks, no forbidden requests, owned data/processes removed.
[Scale receipt](evidence/2026-12-08-delimited-scale.json).
Do not treat this single scale point as a matched large speedup or repeat
qualification of every delimited route. No large MKV work was replayed.

## AVI/OGV rotation contract and early destination selection fixed

The exact MP4-to-AVI and MKV-to-OGV copy routes warned and dropped 90°
display metadata; both outputs matched all 24 unrotated source frame
hashes. Registry and per-source preview now agree with the shipped
behavior, rather than claiming rejection. No native engine or profile
visibility changed; the separate MKV-to-AVI hold still applies.

The check exposed an async selection bug: the preferred route could
overwrite a user's earlier choice once source inspection finished. A
deliberately held real inspection now verifies that OGV stays chosen
through completion and conversion. The final text-only browser pass checked
both updated previews without reconverting. [Receipt](evidence/2026-12-08-avi-ogv-rotation-and-selection.json).

## Conversion plan distinguishes packet copy from rotation metadata

The selected route now tells the user about detected rotation before
conversion, when a reviewed copy route drops it, can keep compatible
rotation, or has no confirmed mapping. No known limitation is applied
to an excluded/blocked stream or taken as a claim of pixel autorotation.
Headless Chrome switched one small rotated MKV between MPEG-TS, FLV
and MOV. The two actual outputs (FLV/MOV) independently matched all 72
unrotated source frames; FLV dropped 90° with a runtime warning and MOV
retained 90°. All owned files were removed. [Receipt](evidence/2026-12-08-destination-presentation.json).

The AVI/OGV registry conflict uncovered by this work is resolved in the
newer checkpoint above. No MKV-wide, full-tree, or scaling pass.

## Matroska/WebM presentation facts visible before conversion

The same 4 KiB scout fast path now discloses container crop, display units,
color and projection/flat rotation when unambiguous. The 780,989 B MKV
showed 90° counterclockwise and BT.709 limited; the generated 31,108 B WebM
showed 180×90 coded and 240×90 display. FFprobe and both headless source
panels agreed. [Receipt](evidence/2026-12-08-matroska-video-presentation.json).
No additional reads, conversion speed, output-preservation, or public route
claim. The newer checkpoint compares selected destinations; there is no
need to replay unchanged ISO or Matroska source tests.

## ISO container presentation facts visible before conversion

The bounded MP4/MOV/3GP source inspection now discloses exact right-angle
`tkhd` rotation, declared pixel aspect and `nclc`/`nclx` color. It does not
turn exotic transforms into angles or infer absent range/codec fields.
FFprobe verified three genuine input fixtures (436–490 B inspected);
the MP4 page displayed all three facts in headless Chrome. No conversion
path, route qualification or MKV decision changed. The 3GP fixture has
codec-level BT.709 but no `colr` and correctly reports no container color.
Broader container and destination-specific disclosure are still open; there
is no reason to rerun these ISO controls without a relevant parser change.
[Receipt](evidence/2026-12-08-iso-video-presentation.json).

## BZIP2 and XZ allocation failure recovery verified

Both adapters now own codec resources during partial setup, including when
an allocator throws or the input reader cannot open. The three pinned Wasm
modules (BZIP2, XZ, compact XZ decoder) all released their partially acquired
handle and input buffer after a real, deliberately oversized allocation
trapped. The freed allocation was reusable in the same heap.

In the production app, headless Chrome rejected an unchanged XZ fixture at
the 32 MiB decoder limit and recovered after a forced allocation triggered
BZIP2's real OOM. Both failures left zero output entries, and same-page
retries produced the exact 122 B payload. [Receipt](evidence/2026-12-08-compression-wasm-recovery.json).
This is a scoped fixture-size check, not a browser-wide cap, native destination,
or other-engine recovery claim. The shared worker changed; past exact-build
media receipts are still historical, and no unchanged MKV retest is planned.

## Release Wasm memory declarations audited in CI

The fresh default package passed the new static gate: 19 standalone Wasm
modules (86,559,950 B), each with the reviewed initial and maximum pages and
the expected imported/shared topology. The existing package verifier matched
all 93 engine files and found no qualification SVG binary or manifest. CI's
release verification job now enforces the new audit; this result is local.
[Test ledger](TESTED.md) · [Audit command](scripts/audit-release-wasm-memory.mjs).

This closes the declaration check only. Runtime allocation and fail-safe
recovery remain distinct; an explicit Wasm maximum does not prove the
250 MiB process-tree limit. SVG and MKV publication decisions are unchanged.
See the newer compression recovery evidence above for one runtime slice.

## Private DOCX list marker styling verified

The streamed DOCX-to-HTML candidate now preserves explicit list-symbol
bold, italic, underline, strike, and safe RGB/theme color on the marker
only. It doesn't copy font names, exact Word underline patterns, or
geometry. The no-media-change update modifies the shared converter bundle;
the previous exact MKV worker receipts remain historical to their build.

The genuine headless Chrome control generated four byte-identical
228,164 B HTML files; independent validation checked 13 styled markers,
18 semantic cases, nested lists/tables and paragraph isolation. Payload
cancellation, injected write rejection and recovery passed. Whole-tree
79.480 MiB, 434 valid samples and zero unavailable; all owned outputs
removed and `test.mkv` unchanged. No public promotion, new scale, native
picker, or headed/manual claim. [Receipt](evidence/2026-12-08T00-34-11-104Z-docx-html-qualification.json).

## Repeated 5.35 GB failure attributed to Chrome's on-device model service

The live early witness identified the dominant exact process birth as
`on_device_model.mojom.OnDeviceModelService`. It started 180.585 s after
the Chrome root, and the 8 ms query was bracketed by native samples of that
same birth. It used 248.090 MiB at the **343.395 MiB** whole-tree peak;
the 250 MiB gate failed and cancelled job 2 after 5,947,362 B reported
output. No job 3 or fresh fourth. Job 1 produced the exact validated
5,350,648,699 B MP4 in 126.989 s (198.965 MiB peak, 3.523 MiB cleanup).
No controlled speed comparison. All owned scratch/output and browser
processes were cleaned up; protected size and SHA were unchanged.

Keep this route withheld. No more identical stress runs on this Chrome
configuration: the separate [blank-page control](evidence/2026-10-22-chromium-startup-model-service.json)
also saw this service with no app or selected media (older Chrome). The
current evidence does not establish which code triggered it or identify
the preceding December run's unknown birth. Do not disable services,
drop their bytes, or shift the settled baseline. Continue other open
product requirements until there is a distinct compliant MKV change.
[Native replay](evidence/2026-12-08T00-21-23-811Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json) ·
[HTML](evidence/2026-12-08T00-21-23-811Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html).

## Earlier witness for a fresh high-memory Chrome child verified

The served-static 5.35 GB repeat harness can now issue a nonblocking browser
CDP process-info query when an active native batch shows a fresh Chrome child
at or above 64 MiB. Four queries per session, one outstanding, two candidates
each. Both the owned root and the child must have the same exact native birth
in samples that bracket the CDP query. Missing/reused/already exited births
stay unknown; no CPU counters, command lines, or media are recorded by it.
Primary native samples, both memory limits, cancellation, and normal browser
services are unchanged. Any observer cost remains inside the measured tree.

Live no-media control (4 MiB diagnostic trigger only): three completed queries
took 3/2/2 ms and matched four renderer and one Chrome service birth. The
fourth, pending on shutdown, stayed unknown. Profile and owned processes
removed. This does not retrospectively classify the 343.547 MiB failure.
The witness was subsequently used in the 343.395 MiB failure above.
[Live control](evidence/2026-12-08T00-18-35-771Z-chromium-live-burst-role.json).

## Current served-static 5.35 GB repeat failed on a different process birth

The post-inspection-worker build passed job 1: exact validated
5,350,648,699 B MP4 in 89.841 s, 189.750 MiB above settled blank,
6.402 MiB after cleanup over loaded idle. Job 2 hit **343.547 MiB**
against the unchanged 250 MiB limit and was cancelled, with 570,715,997 B
reported by the terminal worker. No job 3 or cold fourth. Actual served
code, no response substitution; output/profile/fixture cleanup passed,
protected SHA unchanged. No speed-up or regression isolated by this test.

The largest growth was a new child seen for 14 samples in about 1.4 s,
not the persistent page renderer identified in November. It held 249.227
MiB at the full-tree peak and independently reached 264.301 MiB. Role
remains **unknown**: all 16 background classification calls had been
spent and the after-cancel census missed it. The separate renderer
was classified; that does not classify the transient child. The new early
witness above is ready; don't rerun without it or drop the child from the total.
[Report](evidence/2026-12-08T00-07-17-047Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json) ·
[HTML](evidence/2026-12-08T00-07-17-047Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html).

## Media header parsing moved off the page; new exact small MKV gate passes

Each eligible source selection now uses a short-lived dedicated parser worker.
Changing files terminates the obsolete worker, and the page receives only the
bounded summary. The converter entry bundle dropped from 355,546 to 304,350 B
uncompressed; the 52,638 B worker is loaded only for supported media. The
converter worker, native core, and parser byte ceilings are unchanged.

The new served-static small gate on Chrome 158.0.8127.108 observed five
inspectors start and all five close, three byte-identical 11,894,121 B MP4s,
payload cancellation, write failure and both recoveries. Whole-tree
159.586 MiB over blank, 28.453 MiB cleanup over loaded idle; no missing samples,
all disposable data removed, protected SHA unchanged. The earlier browser
attempt only failed the harness's visibility check inside collapsed details.
No speed or causal memory improvement is proven across different Chrome builds.
The changed build's 5.35 GB repeat failed as recorded above; the previous
250.781 MiB failure also remains recorded. No public release yet.
[New small receipt](evidence/2026-12-08T00-03-25-859Z-mkv-hevc-header-core-production-static-small.json).

## Previous post-OPFS MKV small recovery gate

The post-cleanup build passed the served-static MKV small gate: three
byte-identical validated 11,894,121 B MP4s, cancellation after real
destination writes, and recovery from an injected bounded-write error.
Whole-Chromium 189.297 MiB over settled blank and 37.273 MiB cleanup
over loaded idle. Browser and outputs removed; protected SHA unchanged.
The actual served page bundle and unchanged worker were authenticated.
At that checkpoint, large runs gained exact compiled page and native-core
preflight. The new post-inspection-worker receipt now also pins the parser
worker. No repeat, native picker, or public acceptance at either checkpoint.
[Small receipt](evidence/2026-11-22T08-27-44-808Z-mkv-hevc-header-core-production-static-small.json).

## Two-tab temporary-storage cleanup verified

Fixed a production cleanup race: startup and manual sweeps now take an
exclusive origin-wide Web Lock, while storage-using conversions hold a
shared lock for their batch, staged copy, and owned error cleanup. Sweeps
defer visibly rather than touch active files; they only remove known
scratch-file namespaces. No lock on ordinary direct saves.
A real headless two-tab TXT-to-HTML control verified both deferrals,
valid output, and successful cleanup preserving an unrelated file.
Older open tabs must be reloaded to participate. No MKV release or
memory claim; the new exact small qualification is recorded above.
[Receipt](evidence/2026-11-22T08-22-08-905Z-opfs-two-tab-cleanup.json).

## Listener census changes the next MKV investigation

One new headless served-static 5.35 GB diagnostic completed in 40.377 s,
with exactly 5,350,648,699 B of validated MP4, 225.055 MiB whole-tree
peak over blank, and 86.754 MiB stable cleanup over loaded idle. The
disposable input/output/profile were removed and protected SHA unchanged.
There were **zero explicit main-world `addEventListener`/`removeEventListener`
calls** between pre-start and 1,075,050,607 B of active output, even as
Chrome's sampled live listener count moved 179 → 423. The prior
listener-count rise is not evidence of accumulating explicit app
registrations. The two measurements have different scope, and native
registrations, other worlds, `on*` properties and activity after the
checkpoint are not covered by the call counter.

Same page renderer OS private: 39.820 / 157.723 / 116.266 MiB at
loaded/active/cleanup. Blink main heap size: 3 / 33.375 / 62.875 MiB;
page-realm embedder used bytes: 3,022,800 / 31,555,312 / 4,982,840.
These are separate measurements, not quantities to subtract or sum.
Next distinguish Blink retained heap capacity from live data and identify
what drives its post-job footprint. Do not replay the listener census,
change progress cadence based on listener counts, or treat this one run
as repeat acceptance. The original 250.781 MiB failure still stands.
[Listener census](evidence/2026-11-22T08-11-06-118Z-mkv-hevc-header-core-production-static-scale-5gb-renderer-diagnostic.json).

## Active 5.35 GB renderer allocator profile captured

One served-static diagnostic save produced the exact 5,350,648,699 B
MP4 (42.076 s) with no response substitution. Whole-Chrome peak
225.309 MiB, stable cleanup 26.938 MiB over idle; this was one perturbing
diagnostic, not a repeat or release pass. Output and owned scratch were
removed and the protected original was unchanged.

Same renderer birth across loaded / active after 1 GiB / stable cleanup:
OS private 42.598 / 170.266 / 58.840 MiB, Blink main-thread heap size
3.125 / 38.375 / 6.625 MiB and workers 0.750 / 5.500 / 0.750 MiB.
Live ArrayBuffer partition allocations were 4,656 / 1,319,488 / 1,056 B.
Native Wasm was 24 MiB in the active checkpoint. The conversion worker
was replaced; the same page stayed alive. DOM listener counters were
179 pre-job, 456 active and 183 after stable cleanup. These are phase
witnesses, not proof of a listener leak or allocation call site; allocator
families overlap and must not be added. Inspect page-side progress/
listener lifecycle next. Do not revive read-fill tuning, force GC,
exclude a process, or replay the failed repeat unchanged.
[Diagnostic](evidence/2026-11-22T08-00-55-184Z-mkv-hevc-header-core-production-static-scale-5gb-renderer-diagnostic.json).

## Failed 5.35 GB repeat attributed to a same-birth renderer

The failed run's retained birth census identifies PID 25708 as a
**renderer**, not the on-device utility process seen in the separate
staged failure. The exact native PID, parent, creation time and FILETIME
match. Its stable private memory was 14.563 MiB blank, 38.949 MiB loaded,
and 115.176 / 113.590 MiB after the first two cleanups. The 247.176 MiB
renderer spike on job three was not a monotonic cleanup staircase. The
whole Chrome failure stays 250.781 MiB with every process included.
Allocation and call-site cause are still unknown.
[Offline reconciliation](evidence/2026-11-22-mkv-static-scale-renderer-reconciliation.json).

## Static package 5.35 GB repeat gate failed at 250.781 MiB on job three

The first two same-page saves from the actual static package passed:
exact 5,350,648,699 B MP4 outputs in 58.712/37.884 s, memory
193.102/246.801 MiB, post-job cleanup 67.840/59.391 MiB. The third
hit **250.781 MiB** against the unchanged 250 MiB gate and was cancelled
after roughly 1.37 GB of partial output. No third validation or
fresh-session fourth run. Replayed 1,502 raw rows (1,000 conversion,
zero missing). No replacement responses, retained media or scratch;
all recorded process births cleared and protected original unchanged.

One same-birth Chrome child (PID 25708) grew from 14.563 MiB at the last
blank sample to 247.176 MiB at the actual peak: **232.613 MiB diagnostic
growth**, included in the unchanged complete-tree acceptance calculation.
It predates the blank baseline, so the later census skipped it. The
independent earlier witness was reconciled above. Future attribution
uses exact birth identity and growth to include early births, too.
Allocator cause remains unverified; don't bypass the cap or replay unchanged.
[Report](evidence/2026-11-22T07-49-47-193Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json),
[CSV](evidence/2026-11-22T07-49-47-193Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.csv),
[HTML](evidence/2026-11-22T07-49-47-193Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html).

## Corrected MKV served package: small real Chrome recovery passed

The real local server delivered both engine files five times without
replaced responses. Three exact small MP4s, independent packet/decoded
content, cancellation at 11.9 MB, a rejected write and both recoveries
passed. 158.953 MiB over blank and stable cleanup 44.477 MiB over loaded
idle. Owned scratch removed, protected original unchanged. The separate
5.35 GB gate on the same static package bytes is reported above.
[Browser receipt](evidence/2026-11-22T07-47-59-120Z-mkv-hevc-header-core-production-static-small.json).

## Corrected MKV: fresh reproduction and real static delivery passed

[Hosted run 44998996220](https://github.com/tanishqbaweja/fileconverter/actions/runs/44998996220)
rebuilt the corrected engine on pinned Emscripten without Docker. All ten
artifacts matched the earlier qualified bytes, as did Wasm memory and ABI.
Verified private package layout, retained only one 1,350-byte receipt
archive and passed hosted owned cleanup. [Hosted evidence](evidence/2026-11-22-mkv-hevc-header-hosted-reproduction.json).

A separate local production-server smoke with no interception served the
exact qualified loader/Wasm/license with the expected MIME and security
headers. The normal build returned 404 for all three paths and served the
same worker bytes. Both owned servers/copies were removed. The first
private-package attempt failed because the license lacked a MIME type;
the passing copy explicitly serves that license as text. No selected media,
browser, default public bundle or registry change from the HTTP smoke.
Actual small browser recovery on this layout is now recorded above.
[Passing HTTP receipt](evidence/2026-11-22T07-43-18-367Z-mkv-private-static-delivery.json),
[first attempt](evidence/2026-11-22T07-42-44-058Z-mkv-private-static-delivery.json).

## 5.35 GB matched read experiment: do not adopt the fill strategy

Four real normal-Chrome jobs used the same exact source, output handle
type, production worker and Wasm, in fresh sessions ordered control /
fill / fill / control. Only the experiment's private instrumented
JavaScript loader changes the native-facing read. All four exact
5,350,648,699 B MP4s passed independent hash/structure/edit checks and
were deleted with owned scratch. Source `test.mkv` remained unchanged.

Control times: **84.157 / 52.289 s**. Fill: **51.362 / 86.507 s**.
Fill cut native read crossings to 20,401 in both arms (control 37,724 and
39,756), but reversed from 39% faster to 65% slower. Input-read wait moved
with elapsed time (control 44.890 / 13.155 s; fill 11.671 / 48.131 s);
file-API writes stayed at 26.014–27.083 s. The source of read-wait variation
is unproved; no OS cache flush. All whole-Chrome peaks were 205.926–217.469
MiB. Replayed 4,015 native rows; one unavailable conversion sample was
excluded, not zeroed. No product change or speedup; don't repeat this
candidate unchanged. Next: qualify corrected-core release delivery and
large repeat coverage. Keep broader scope open; new speed work needs a
different, measured hypothesis.
[Read A/B report](evidence/2026-11-22T07-21-26-089Z-mkv-hevc-header-core-production-direct-scale-5gb-read-ab.json).

## 9.51 GB timing diagnostic: browser I/O dominated this run

The diagnostic used the exact production worker and Wasm; only the
private module's JavaScript loader was instrumented. It wrote the exact
9,512,261,399-byte MP4 in **83.396 s**. Awaited read callbacks accounted for
**22.669 s** (73,443 calls), native file-API writes **41.837 s** (9,602 calls),
the rest of the write callbacks **1.248 s**, and native time outside those
callbacks **17.399 s**. Final file close was 3.37 ms; all file writes were
sequential. The native residual also includes scheduling and bridge work,
not just codec CPU; the write wait is not a disk-only measurement.

Exact independent disk validation and finally cleanup passed. The full
Chrome peak was **249.738 MiB**, stable cleanup **8.387 MiB** over idle;
1,300 retained rows, 766 conversion samples, zero unavailable. Protected
original unchanged. Do not promote this instrumented run to production
acceptance or infer it explains the prior 154.836 s. The earlier same
diagnostic reached completion at 145.743 s before its parser failed.

The proposed bounded BYOB fill candidate was tested and rejected above.
Do not revive synchronous Blob reads or enlarge write buffers based on
this near-limit diagnostic.
[Timing report](evidence/2026-11-21T18-50-22-864Z-mkv-hevc-header-core-production-direct-scale-near10gb-io-profile.json).

### Earlier unmatched timing and first diagnostic (retained)

The prior 91.319 s overlay ran Chrome 157.0.8103.51; the 154.836 s
production pass ran 158.0.8127.36. Their loader/writer JavaScript also
differs; these times are not a controlled regression comparison.
An instrumented JavaScript-loader-only run finished in the browser but its
early timing assertion wrongly required AVIO to read every container byte.
The I/O breakdown and independent output validation were not recorded.
Owned files were removed and the protected source matched. The successful
follow-up above fixes the assertion and defers timing failure until after
validation and stable cleanup.
[First diagnostic](evidence/2026-11-21T18-44-29-802Z-mkv-hevc-header-core-production-direct-scale-near10gb-io-profile.json).

## Critical path: actual production direct-save reached 9.51 GB

After the protected original 3+1 and 5.35 GB direct pass, the unchanged
production worker remuxed a real 9,507,509,956 B MKV into an exact
9,512,261,399 B MP4. Exact source/output SHA and native build bind the
prior independently decoded 460,800-frame/PCM/packet result; new disk
structure/edits passed. Real handle with zero app stage. **154.836 s**
(58.588 MiB/s); **221.348 MiB** complete Chrome over blank, **7.379 MiB**
stable cleanup over loaded idle. All 1,908 raw rows replayed, including
1,421 valid conversion samples with zero unavailable; no forbidden requests
or disposable files left, and the protected original SHA-256 is unchanged.

Observed worst full-tree peaks: original 3+1 213.074 MiB, single 5.35 GB
218.715 MiB, single 9.51 GB 221.348 MiB. Do not equate the two single
scale passes with repeated long-session or public acceptance. The 9.51 GB
time exceeds the unmatched historical overlay's 91.319 s; investigate
where the time went before claiming a regression or a speedup. Do not
rerun unchanged simply to gather another timing: use controlled I/O
attribution or a planned matched comparison. Release engine delivery,
full-scale repeats, native picker and other browsers are still open.
[JSON](evidence/2026-11-21T18-33-36-740Z-mkv-hevc-header-core-production-direct-scale-near10gb.json),
[CSV](evidence/2026-11-21T18-33-36-740Z-mkv-hevc-header-core-production-direct-scale-near10gb.csv),
[HTML](evidence/2026-11-21T18-33-36-740Z-mkv-hevc-header-core-production-direct-scale-near10gb.html).

## Production direct-save 5.35 GB scaling passed

The exact regenerated 5,347,972,392 B source and 5,350,648,699 B browser
MP4 matched the prior full packet/decoded-content evidence on the same
native build. Fresh whole-output SHA, structure and edits passed. Real
production handle, zero app staging: **37.495 s** at 136.094 MiB/s,
**218.715 MiB** full-tree and **4.047 MiB** stable cleanup above idle.
All 667 native rows replayed (344 valid conversion, zero unavailable).
Profiles, generated source and output removed; protected original unchanged.
The separate real 9.51 GB direct production run now passes above. No public
release or repeat/paired speed claim for the 5.35 GB case.
[JSON](evidence/2026-11-21T18-30-48-338Z-mkv-hevc-header-core-production-direct-scale-5gb.json),
[CSV](evidence/2026-11-21T18-30-48-338Z-mkv-hevc-header-core-production-direct-scale-5gb.csv),
[HTML](evidence/2026-11-21T18-30-48-338Z-mkv-hevc-header-core-production-direct-scale-5gb.html).

### First scaling attempt (retained)

The first unchanged-worker production direct 5.35 GB save made the exact,
independently validated 5,350,648,699 B MP4 in 38.098 s, at 197.965 MiB
above blank. The output and scratch were removed. A harness-only fallthrough
mistakenly invoked small-fixture cancellation after that job; stable idle
cleanup was not sampled, so the full gate remained failed. The scheduler now
isolates that control to small mode. [Attempt](evidence/2026-11-21T18-27-10-219Z-mkv-hevc-header-core-production-direct-scale-5gb.json).

## Critical path: corrected production direct-save passed the full original 3+1

The unmodified production worker remuxed all 2,958,573,265 B of `test.mkv`
three times on one page and once in fresh normal-service headless Chrome.
Every actual output was 2,962,151,594 B and exactly matched the independently
qualified all-packet/PCM/296,160-frame output SHA-256. Fresh disk SHA,
structure and edit-list checks passed; no new full-decode claim.
Times were 33.943 / 38.141 / 22.917 / 22.943 s (74–123 MiB/s);
worst full-tree peak **213.074 MiB** versus 250, worst stable cleanup
**74.465 MiB** over loaded idle versus 96. Replayed 2,082 native rows
(1,083 conversion, zero unavailable during conversion). Zero app-managed
stage or forbidden requests. No retained output or owned browser/server
scratch. Original size and full SHA-256 unchanged.

The actual production direct-handle scaling passes are above. Verify release
delivery/eligibility before public promotion. Do not rerun the protected 3+1
unchanged. The old staged failure stands; raw timing is not a matched speedup.
[JSON](evidence/2026-11-21T18-17-03-912Z-mkv-hevc-header-core-production-direct-original-repeats.json),
[CSV](evidence/2026-11-21T18-17-03-912Z-mkv-hevc-header-core-production-direct-original-repeats.csv),
[HTML](evidence/2026-11-21T18-17-03-912Z-mkv-hevc-header-core-production-direct-original-repeats.html).

## Corrected direct-save MKV small headless control passed

Three 11,894,121 B production direct-handle outputs matched the exact MP4
and passed fresh packet/timing and full decoded video/PCM checks. Cancellation
after 14,930,949 B on a 142,615,516 B disposable fixture and an injected
bounded-write rejection each recovered to the exact output. Zero app staging,
no forbidden requests or owned leftovers; `test.mkv` size/SHA-256 unchanged.
Normal full Chrome tree: 158.699 MiB over blank across the five cases, 42.789
MiB over loaded idle at stable cleanup; replayed 245 complete measurement rows.
The three successful outputs used page reloads, not same-page stress repeats.
The protected-original 3+1 is now recorded above. Do not repeat this small
control unchanged. No speed comparison or public promotion.
[Passing browser report](evidence/2026-11-21T18-11-17-379Z-mkv-hevc-header-core-production-direct-small.json).

### First browser attempt (retained)

The first small headless run used the unmodified production worker and a real
OPFS-backed selected handle. The 11,894,121 B MP4 matched the independently
qualified exact output; fresh packet/timing, decoded video and PCM all passed.
No app-managed staging. The second job outran the cancellation observer:
the harness timed out, so that five-case run did not pass. Both owned directories were removed;
`test.mkv` was not selected, and pre/post SHA-256 matched.
[First browser report](evidence/2026-11-21T18-08-48-264Z-mkv-hevc-header-core-production-direct-small.json).

The normal app/worker now support a localhost-only corrected `mkv-to-mp4`
direct-handle test branch. It uses one awaited 1 MiB copy slot, preserves
seek offsets, and aborts on failed initialization. Separate authenticated core
URLs prevent silently using the defective published muxer; the private assets
were not shipped and the public hold is unchanged. 37 focused source checks,
TypeScript, lint, build, and 402 public manifest entries passed in the source
cycle. No verified speedup, protected-original direct-save, or public memory
claim. The unchanged staged failure stays failed.
[Receipt](evidence/2026-11-21-mkv-corrected-direct-production-source.json).

## Physical MP4 timed-text offsets beyond 4 GiB verified in Chrome

`node scripts/qualify-timed-text-webvtt.mjs --co64-mp4` passed on a genuine
4,570,039,051 B MP4 (768 real-media loops, 221,184 declared video frames).
All 6,144 late selected cues are physically beyond byte 4,558,723,517.
Five exact 2,156,616 B browser outputs include all late cues and 20 earlier
calibration cues. Each success read 1,911,762 B, only 1,035 B above the small
MP4 control. Normal Chrome tree peaked 70.766 MiB; max cleanup 11.387 MiB.
Cancellation, write rejection, both recoveries, privacy, 910-row replay and
cleanup passed. No generated file left; no `test.mkv` use. This is subtitle
extraction, not a full-video conversion or throughput result. Do not replay
unchanged. [Receipt](evidence/2026-11-21-timed-text-physical-co64-mp4-browser.json).

## Combined DOCX formatting headless production control passed

`node scripts/qualify-docx-html.mjs --color-alignment-vertical-control`:
four real-handle outputs matched the 295,634 B independent oracle on 14
color/vertical-formatting segments and six paragraph layouts. Three repeats,
cancel after 1,900,544 B observed, injected write rejection and exact recovery
passed. Whole Chrome peaked 83.289 MiB over blank and cleanup peaked 1.555 MiB
over loaded idle. Zero forbidden requests; no owned leftovers; `test.mkv`
pre/post size and full SHA-256 unchanged. Replayed all 738 native rows and
validated all 34 source pins. 196 DOCX tests, fresh build, syntax and lint pass.
No public, scaling, native-picker or headed claim. Do not replay the three
small formatting variants unchanged. [Report](evidence/2026-11-21T17-38-18-177Z-docx-html-qualification.json).

## Small MOV and 3GP timed-text headless production controls passed

Two serial fresh normal-service Chrome 158 sessions independently qualified
small MOV (`qt  `) and 3GP (`3gp6`) with two real `tx3g` tracks each. All ten
completed outputs matched the independent 6,144-cue, 2,155,445 B oracle.
Both controls passed three same-page repeats, real-payload cancellation,
injected write rejection and both recoveries. Whole-tree peaks 69.039/71.074
MiB; max cleanup 14.621/15.926 MiB. All 1,833 native rows replayed; no forbidden
requests or owned browser, fixture, output, or server leftovers. The separate
small MP4 control below also passed. Larger MOV/3GP and dedicated fresh-repeat,
native picker and other-browser acceptance remain open. No public promotion or matched browser
speed claim. [Receipt](evidence/2026-11-21-timed-text-mov-3gp-browser-controls.json).

## Verified: bounded Matroska/WebM source preview

The preview now checks local indexed chapter, attachment, and tag headers past
the first known Cluster. On `test.mkv`, it found an indexed attachment and tags
near EOF in 65,524 total bytes, below the original 64 KiB ceiling. FFprobe found
one attached PNG, four format tags, and zero chapters. Source size and full
SHA-256 matched before/after. Two real leading-track fixtures read 4 KiB
instead of 64 KiB with identical disclosed facts. 80 focused tests, build,
TS, lint and 402 public manifest entries passed. No remux, speed, or memory
acceptance claim. [Receipt](evidence/2026-11-21-matroska-indexed-metadata.json).
At completion of this inspection C: had ~10 GiB free; check the guard for the
pending small browser gates. Do not replay the unchanged failed large runs.

## Verified offline: private DOCX superscript/subscript

DOCX-to-HTML now emits semantic `<sup>`/`<sub>` for direct and inherited run
formatting and honors explicit baseline resets. Exact Word font metrics and
custom `w:position` offsets remain unsupported. A real 37,611 B DOCX produced
171,850 B HTML in three writes; the independent parser verified 14 segments
and rejected five mutations. 209 affected tests, production build, TypeScript,
scoped lint and the 402-entry public manifest audit passed. No browser, public
route, or `test.mkv` change in this preflight. The combined control above
now covers this feature in a real browser. [Receipt](evidence/2026-11-21-docx-run-vertical.json).

## Verified speed improvement: private timed-text file reads

The extractor now coalesces consecutive samples only within a selected-track
chunk (up to 16 KiB or 64 samples). A larger sample keeps its original exact
128 KiB limit. Same genuine MP4, eight interleaved file-backed Node runs per
variant: 12,389 → 332 reads and 1,125.392 → 84.824 ms median for 6,144 cues.
Bytes read, output hash, 33 write sizes, one pending write and warnings match.
The tiny track stayed at 94 reads and about 4.5 ms. Cancellation control
kept the same output prefix with 4,576 extra lookahead bytes. 37 focused tests,
TypeScript, scoped lint, production build and 402 public evidence checks passed.
This is not browser speed/memory evidence. C: still 0 B; no replay of the old
fixture-only gate. [Benchmark](evidence/2026-11-21-timed-text-read-windows-benchmark.json).

## Small MP4 timed-text headless production control passed

On normal-service Chrome 158, all five complete real-handle outputs matched
the independent 6,144-cue, 2,155,445 B oracle. Three same-page repeats,
cancellation after 327,679 B written, injected write failure and both
recoveries passed. Peak complete-tree private memory was 72.785 MiB over the
same blank, max cleanup 6.098 MiB over loaded idle (unchanged 250/96 caps).
No forbidden requests or retained output; owned process/profile cleanup and
807-row raw journal independently checked. The first harness failure remains
recorded. No public promotion, matched browser speedup, native-picker or
manual claim. The small MOV/3GP and first physical >4 GiB MP4 controls above
have since passed; a cold repeat at that scale remains open. Do not repeat
this small gate unchanged.
[Receipt](evidence/2026-11-21-timed-text-mp4-browser-control.json).

## Next timed-text browser run: cancellation fixture verified offline

The earlier 125 B controls cannot reach the real-write cancellation trigger.
`node scripts/check-timed-text-browser-fixture.mjs` created a genuine 2,848,610 B
MP4 and independently checked every cue of two `tx3g` tracks. In Node the
engine selected track 4 and matched all 6,144 cues and the 2,155,445 B output
hash, with 16 KiB reads, up to 64 KiB per write, and one pending write.
The first UTF-8-safe write was 65,535 B; the cumulative 65,536 B trigger was
crossed on write two. The Node control stopped there. No actual browser
destination, cancellation, or memory result yet; C: still has 0 B free.
Scratch was removed. The headless driver above now reuses it; do not repeat
the preflight unchanged. [Receipt](evidence/2026-11-21-timed-text-browser-fixture-preflight.json).

## Latest implementation: private timed-text sidecar in the app

Local qualification now offers MP4, MOV and 3GP to WebVTT with explicit
single-file track selection. The production worker checks localhost and
the on-disk track ID and routes writes through the existing transactional
destination. The real-asset worker bundle ran in Node against a destination
test double: three exact 125 B results, correct track IDs, write failure
and cancellation preserved pre-existing output, and same-worker recovery
matched bytes. 507 affected portable tests, build, TS, lint and 402 public
audit entries passed. No browser filesystem/memory proof or public route
change; C: still 0 B. [Receipt](evidence/2026-11-21-timed-text-private-integration.json).

## Latest implementation: bounded timed-text extraction engine

The new local engine extracts one selected `tx3g` track from non-fragmented
MP4/MOV/3GP to WebVTT, including cue gaps and bounded edit lists. This earlier
engine receipt predates app integration. Genuine two-track fixtures, with different text
on the unselected track, all produced the same independently verified 125 B
WebVTT (two cues per file). Each run read only 967–999 bytes from ~339 kB.
47 focused checks, TS, lint, browser-target bundling and the 402-entry audit
passed. Synthetic 5 GiB addressing is not a physical stress result. No Chrome
launch, test.mkv read or disposable output retained. The next browser gates
use the private integration above.
[Receipt](evidence/2026-11-21-timed-text-webvtt-engine.json).

## Latest implementation: timed subtitles in the source panel

MP4, MOV and 3GP now disclose recognized timed subtitle tracks and declared
languages before conversion. The planner flags unsupported Matroska timed-text
copy and shows the existing MPEG-TS/FLV exclusions. ISO WebVTT/XML framing
needs native verification; no new subtitle conversion is claimed.
Three real fixtures, each with two nonempty subtitle tracks, matched FFprobe
using only 1,326–1,376 application header bytes. 50 focused checks, build, TS,
lint and 402 public audit entries passed. Generated fixtures were removed;
no browser, protected original read or registry change. Browser check pending.
[Receipt](evidence/2026-11-21-iso-subtitle-inspection.json).

## Latest implementation: DOCX HTML encoding

The writer encodes into its reusable 64 KiB chunk; a four-byte scratch area
preserves exact chunk boundaries when a UTF-8 character crosses the edge.
Matched in-process Node worker results (old → new median): styled short
paragraphs 332.647 → 287.846 ms (13.5% less time), genuine color/alignment
fixture 41.252 → 40.703 ms, long Unicode 94.181 → 94.183 ms. All three
output hashes, warnings, and write-size sequences match. This is not a
browser, disk, or video throughput claim. All 191 DOCX tests, build, TS,
scoped lint and the 402-entry evidence audit passed; no browser ran on full C:.
[Detailed benchmark](evidence/2026-11-21-docx-html-encoding-benchmark.json).

## Historical DOCX preflight: combined color and alignment

The previous worker preflight prepared both small controls for:
`node scripts/qualify-docx-html.mjs --color-alignment-control`.
Use Python with python-docx 1.2.0 on PATH or set `WITHIN_DOCX_FIXTURE_PYTHON`.
The 38,065 B Word fixture produced 295,513 B in worker preflight; independent
checks found all 14 color/text/emphasis segments and six alignment/structure
cases, and rejected all 15 mutations. Color-only fixture/output hashes match
the old receipt. 189 DOCX checks, driver syntax and scoped lint passed.
The new command actually refused C: with 0 B free before browser/profile or
`test.mkv` access. The 250 MiB complete-tree, 96 MiB cleanup, three repeats,
real-write cancellation, write-failure and recovery gates are unchanged.
The later three-feature run above covers the pending small browser controls;
don't rerun this earlier worker preflight unchanged.
[Receipt](evidence/2026-11-21-docx-color-alignment-fixture-preflight.json).

## Latest implementation: private DOCX paragraph alignment

DOCX-to-HTML now retains left/right/center/justify and leading/trailing edges
from document defaults, named/default paragraph styles and direct overrides.
An RTL paragraph layout affects edge selection without forcing HTML text order.
Special spacing modes fall back to the leading edge with one warning.
An independent parser verified eight paragraphs and rejected four mutations
on a genuine, deterministically recreated 37,064 B DOCX. Its 1,028 B worker
output was held only in the bounded test buffer. 188 DOCX tests, production
build, TS, lint and 402 public evidence entries passed. C: had 0 B free then;
the combined run above later passed the small browser gate. No browser or
video job was launched during this preflight. [Receipt](evidence/2026-11-21-docx-paragraph-alignment.json).

## Verified improvement: MPEG-TS source inspection

Repeated transport program-map entries no longer allocate duplicate 32 KiB
stream-prefix buffers. Matched Node A/B on the genuine fixture: 6 → 2 prefix
allocations; median 0.186 → 0.137 ms, p90 0.266 → 0.315 ms. On the constructed
96-repeat control: 196 → 2 allocations and median 2.221 → 0.137 ms. All three
fixtures produced identical inspection results and read ranges before/after.
This is pre-conversion source inspection, not transcoding or Chrome memory
evidence. 40 focused checks, build, TS, lint and 402 public evidence entries
passed. C: still had 0 B free. No browser or conversion was launched and
`test.mkv` was not used. [Receipt](evidence/2026-11-21-transport-inspection-allocation.json).

## Pending browser gate: source track languages

The source panel now reports declared track languages for Matroska/WebM and
inspected ISO-BMFF audio/video tracks, including packed codes, QuickTime legacy
codes, and extended-tag overrides. It uses the existing 64 KiB ceilings and
never assumes absent or unspecified tags are English. Track selection, native
muxing and the supported registry are unchanged. 67 focused checks, production
build, TS, scoped lint and the 402-entry public evidence audit passed.
`test.mkv` size/full SHA-256 were unchanged across the read-only checks.
C: still reported zero free bytes; no browser or conversion was launched.
Once safe, check the source panel with the existing multilingual fixtures.
Don't repeat the Node checks or the failed VP9 run unchanged.
See [the receipt](evidence/2026-11-21-media-track-language-inspection.json).

## Historical private DOCX text-color implementation and preflight

Direct RGB/automatic and inherited document-default, paragraph and character
run colors now stream to static HTML. Referenced internal theme/settings XML
are capped at 1 MiB each, retain at most 12 palette slots and 12 mappings, and
never fetch external parts. Theme RGB/system lastClr and HSL tint/shade are
supported; legacy Word rounding may differ. Unresolved theme color uses saved
RGB or browser text color, with one content-free warning. No raw CSS emitted.
The 64 KiB awaited writer and private registry status are unchanged.

188 DOCX/lifecycle checks, production build, TypeScript, affected lint and
402 public evidence entries PASS. This is source/build evidence only, not
runtime/browser/memory qualification for the new color behavior. Earlier
hyperlink/numbering receipts still authenticate their exact historical source
without being treated as proof of current color output. C: reported zero free
bytes; no browser launched, conversion output created or unrelated data removed.
The next fixture/oracle gate is now prepared and checked. Two fresh,
deterministic python-docx 1.2.0 fixture preflights produced the same 37,948 B
DOCX (ZIP CRC and Word package reopen checked) and 295,342 B HTML from the
worker function outside Chrome. The independent parser verified all 14
color/text/emphasis segments; a positive reference passed and all ten
mutations failed. Max 65,536 B writes, one pending, owned scratch removed.
191 focused DOCX/lifecycle checks and affected lint pass. The unchanged
250 MiB whole-tree and 96 MiB cleanup browser gates are wired to
`node scripts/qualify-docx-html.mjs --color-control` (python-docx 1.2.0 on PATH).
An actual pre-launch guard check refused C: with 0 bytes free (requires 512 MiB
system-drive headroom); no browser, test.mkv read, or new browser report then.
The later combined formatting run at the top of this file passed the small gate.
Do not replay the preflight unchanged. The combined color/alignment control
above now covers this small browser gate; preflight is not browser evidence.
No unchanged video run. See `evidence/2026-11-21-docx-color-fixture-preflight.json`.

## Active implementation: private VP9 CPU specialist

LATEST ORIGINAL GATE FAILED; do NOT replay. Actual receipt prefix:
`evidence/2026-11-20-vp9-cpu-specialist-original-startup-44735542199`, fullSHA
59ee51e70d057c3ce19e22552774d6c238657015d34af144092059b9dd2e5b6e.
Same untouched2,958,573,265B original/1920x804/24fps/4Mbps/250MiB originalblank.
After155.083s CPU work, whole-tree380.58203125MiB FAIL; normal cancellation,
29,451,841B read/22,962,542B written/96writes before transactional abort0B.
FULL1675native100ms records replayed,1420valid/0missing active. Raw5,592,378B
verified/compressed to84,709B, raw removed. CSV all1675rows + HTML graph + compact
analysis JSON retained. All47sourcepins/HTTP/trace/original integrity verified.

This run NOW has contemporary exact-birth attribution: PID20340,parent10428,
FILETIME134396524431630101 is on_device_model.mojom.OnDeviceModelService.
It contributes237.09765625MiB AT THE WHOLE-TREE PEAK, INCLUDED. Its separate
later component-only peak249.38671875MiB is not substituted into that total.
Pre-child full-journal203.5546875MiB is diagnostic ONLY, not a passing subwindow.
Application-triggered service allocation unproven; never retroactively label
Nov6's unclassified child using this Nov20 observation.

All47observed owned births and3roots absent; one unrelated reusedPID24444 left
untouched. Exact runtime/stages gone, partial media/profile removed; original
pre/post fullSHA+size unchanged. No full output/frame count/fidelity/scaling/
speed/public acceptance. New18focused checks + affected lint +402public audit
PASS, not a release pass. Initial17/18 evidence assertions wrongly equated the
component-only maximum with its contribution at the global peak; corrected to
verify BOTH observations, without rerunning browser or changing measured failure.
No live job.26.76% smaller static core does NOT solve this default-Chrome gate.
Final12evidence/recipe/suite-contract checks also PASS; no old portable gate
removed. C: has only about7MiB free at final observation; unrelated files and
applications were left alone. All conversion data/profile/journal stayed in repo.

Small specialist browser gate CLOSED, still private. Actual receipt:
`evidence/2026-11-20-vp9-cpu-specialist-qualification-44735542199.json`, SHA256
a934fafbbd6f128b2049f39f9476d990394dfc159d86adc19e99213584118ee7.
Chrome158.0.8127.36 headless, same automatic candidate-attempt -> CPU-fallback,
same pinned58,389B input/settings, four99,413B outputs all golden82bdfd66…82267b.
All48frames/PTS/durations/8metadata fields/SSIM0.993273 independently verified.
Six jobs include real-write cancellation, write failure, three exact recoveries.
Whole active peak186.7734375MiB over SAME earliest stable blank (326598656B ->
522444800B),75valid/0missing active samples; max cleanup1.76171875MiB above
original loaded idle, unchanged250/96MiB gates. Full473sample counts, phase true
peaks and64bounded graph buckets retained, NOT a complete100ms raw journal.
38source pins/HTTP headers+full bytes/trace independently checked; trace has
screenshots/API but no DOM snapshots or response bodies.42observed browser PIDs,
all3roots absent, exact owned runtime/stages absent; disposable outputs/profile
removed, test.mkv pre/post fullSHA+size unchanged. No headed/native-picker/full
original/scaling/other-browser/public/speedup claim.7evidence checks PASS.

Native attempt15 run44735542199/source980c4a934cd1bdf4f05bc957c2bc4440adaabc63
compiled/authenticated, both remote cleanup steps PASS. Actual19decoders,
18demuxers,11parsers,8BSFs preserved; onlyVP9/WebM output, same packed4B tokens,
32/96MiB Wasm, one codec thread/no helper pool, settings/I/O unchanged. Wasm
7,234,214B vs9,877,633B baseline:26.76% STATIC reduction, not matched runtime
savings. Reusable code/proofs9,517,143B in work/vp9-duration-input-44735542199.
Native receipt: evidence/2026-11-20-vp9-cpu-specialist-native-44735542199.json.
59native-source,34related,25recipe/cleanup and7actual-evidence checks PASS in
separate overlapping groups, not an additive distinct-test total; affected lint PASS.
Final27focused checks and unchanged402public evidence audit PASS. New7evidence
checks explicitly require retained native files/trace and belong to mandatory
artifact qualification; recipe tests remain portable, all235prior hosted files
remain portable. No full portable/build/release suite rerun or pass inferred.

Attempt14 terminal44733153901 remains FAILED: removing unrelated muxers removed
automatic AC3_PARSER; exact native inventory guard caught it. Explicit all11parser
retention fixed the cause without weakening support/guard. GH logs now use direct
API, avoiding `gh run view --log` persistent system-drive cache. C: was full,
only~117MiB free after browser test; no unrelated data deleted. No job is live.

NEXT: continue other incomplete original requirements with constraints intact.
Any further video run needs a DISTINCT implementation or explicit browser-specific
hypothesis, not another default-Chrome original replay or service exclusion.
Current exact original CPU profile remains private/unqualified; broader M-09 is
partial, not silently completed or globally unsupported. Preserve this measured
failure and old original9's389.296875MiB/unclassified-child failure separately.
Do not rebuild or repeat passed small control. Production integration, compatible
stream preservation, scaling, matched speed and entire project remain incomplete.

## Current capability increment: private DOCX hyperlinks

Current-model large hyperlink scaling gate CLOSED for the tested pattern:
fixed1024relationships/64bookmarks,2048/32768 genuine stored-ZIP paragraphs,
three repeats each plus one largest in a distinct clean browser. Inputs9,462,927/
148,388,967B -> outputs9,295,737/148,682,577B. Every paragraph, both links, tooltip,
emphasis and bookmark position independently verified; largest4outputs identical
SHA98acd389…7231712. Whole controls187.2734375/184.8515625MiB over their respective
original stable blanks; max per-run cleanup69.6875MiB over original loaded idle,
250/96limits unchanged.1768native rows retained,1321valid/2unavailable active
samples (not zero). Payload cancellation/write-error/exact recovery both sessions.
Owned files/profiles/runtime/server gone, original pre/post fullSHA/size unchanged;
first52observed owned PIDs reconciled by birth (one unrelated PID reuse left
untouched), second numeric PID absence proved. No app/native source change,
service disabling, public/full Word/native external destination/other-browser,
universal flat-memory/leak-free or matched speedup claim. Actual combined JSON/
CSV/HTML: `evidence/2026-11-20T11-46-04-089Z-docx-hyperlink-scaling-series.json`.
30focused tests and affected lint PASS. Initial13/14 evidence tests had a numeric
timestamp compared with an ISO string in a mutation fixture; corrected to select
the real native window, no browser replay or changed gate. Final checkpoint:
`evidence/2026-11-20-docx-hyperlink-scaling-checkpoint.json`.

Implemented and small production-browser qualification PASS, still private.
Explicit HTTP/HTTPS/mailto links, escaped tooltips and bookmark positions retain
text/emphasis without fetching targets. Unsafe/relative/package links keep
inactive text with a content-free warning. Relationship metadata caps at1MiB/
4096entries/1024links; bookmark names/references cap4096each;64KiB backpressured
output unchanged. Nested links reject; frame/history/docLocation, field-code
links and Word's missing-bookmark fallback are not reproduced.

[Actual receipt](evidence/2026-11-20T11-26-08-834Z-docx-html-qualification.json):
37,974B genuine python-docx package -> four identical211,913B HTML outputs.
Chrome158.0.8127.36 headless, three same-page repeats plus payload cancellation,
injected write failure and exact recovery. Independent hardcoded10-link semantic
oracle verifies targets, text, tooltips, emphasis, forward/backward bookmarks and
nested tables; nine rejecting validator mutations. Peak84.23828125MiB over SAME
blank,445valid/0missing active samples; complete795-row native journal retained.
Cleanup max30.62109375MiB over original loaded idle.36static requests/0forbidden;
48observed owned PIDs absent, owned files/profile/runtime/server removed, original
test.mkv pre/post full SHA/size unchanged. No public promotion, large-link scaling,
native picker/external drive, headed/manual, full Word fidelity or speedup claim.

The first11:24:08Z runner failed before launching Chrome because Python's Windows
cp1252 output could not print the Unicode reference; retained zero-case failure,
owned runtime removed. Explicit UTF-8 fixed the helper. Earlier unit8/9 fixture
failure was corrected to exercise image-vs-hyperlink type, not missing styles;
no safety guard weakened.96related and61overlapping checks PASS; after strengthened
caps/actual-evidence checks,14/14 PASS. Build/TypeScript/scoped lint PASS. Portable
snapshot **2917/2917 PASS**,0fail/skip/cancel,111559.0123ms/784selected files;
164 prerequisite qualification files not run. The new evidence-test file and
strengthened cap assertions were verified separately in the14checks, not claimed
as part of that earlier inventory snapshot. All32 browser source pins freshly
reverified;402-entry public evidence audit PASS. Final checkpoint:
[DOCX hyperlink verification](evidence/2026-11-20-docx-hyperlinks-checkpoint.json).

Do not replay this passed scaling series unchanged. Broader Word font/theme,
complex-script/layout and source-element preservation and cross-browser/native
destination coverage remain open in N-08. Return to the retained M-09 CPU-fallback
allocation controls for the next distinct low-memory implementation hypothesis;
do not rerun the unchanged300.87MiB fallback or405.11MiB MKV failure.

## Historical staged-path repeat failure (not the corrected direct path)

The corrected private MKV-to-MP4 core preserves the complete original's packets,
timestamps, decoded video and audio. Its production-staged repeat gate is still
FAILED: first two full outputs validated, third job reached **405.11328125 MiB**
above the SAME original blank, over the unchanged **250 MiB** whole-tree limit.
The route is withheld from public selection; withdrawal is not implementation
completion. No validated third output or clean-session repeat pass exists
for this staged path. The separate corrected direct path passed 3+1 above.

[Reconciled diagnosis](evidence/2026-11-17-mkv-staged-attribution-reconciliation.json):
the exact native birth of the large child was classified by the already-retained
observer as Chrome's on-device model service. The separate later census missed
it. Both observations remain preserved. At the overall peak the child accounts
for 289.3125 MiB, INCLUDED in acceptance. App-triggered service allocation is not
proven. With this same child, passing would require the rest of the tree to fall
39.3125 MiB BELOW the original blank; a saver micro-optimization is not evidence
of such a reduction. Do not exclude the child, disable services, raise limits,
rebase the blank, or rerun the unchanged failed configuration.

The classifier helper was missing from the original receipt's transitive source
pins. Its tracked bytes at the recorded executed commit match current bytes;
this is disclosed, not retroactively called a runtime pin. Future MKV runs now
pin the classifier and native observer directly. Current reporting reconciles
both witnesses; original raw JSON/native journal/historical HTML are untouched.

## Last optimization decision: REJECTED

Holding one writable-stream writer for the entire final stage copy did not
improve the actual saver screen. Interleaved baseline/candidate/candidate/
baseline/baseline/candidate, 256 MiB minus 17 bytes per copy, all six full hashes
identical: baseline median **1586.84 ms**, candidate **1590.01 ms** (0.20% slower).
The proposed runtime was removed; production saver remains byte-identical to
commit 4093c44f. This is isolated saver I/O, NOT a video conversion speed test.
The initial worker-header setup failure is retained separately, not a passing
copy. [Actual comparison](evidence/2026-11-16T23-24-56-258Z-staged-writer-control.json).
Do not retry this candidate unchanged or claim it speeds up conversion.

## Previous completed capability increment

Private bounded DOCX list-numbering preservation: genuine production-browser
small-repeat/cancellation/write-error/recovery proof, 83.296875 MiB peak; still
not full Word fidelity, large-list scaling, external-drive/manual qualification
or public promotion. [Checkpoint](evidence/2026-11-16-docx-numbering-checkpoint.json).
Its historical whole-portable result is 2887/2887; that count does NOT include
new tests added after that checkpoint.

## Historical November 17 stop rules for the staged path

Historical November17 checkpoint verification: **39/39 PASS**, zero skips/failures,
11.60 seconds, including unchanged saver and historical TypeScript overlay
checks, actual archived comparison/attribution and ledger-history preservation.
Affected lint PASS. No full portable/build/browser rerun or release pass claimed.
Post-review malformed-witness guards: all 10 affected checks and affected lint PASS.
Exact command and file list: [verification receipt](evidence/2026-11-17-current-checkpoint-verification.json).

1. Use the reconciled native-birth evidence rather than repeat the diagnosis.
   No large browser replay is needed to authenticate these retained data.
2. Before any further MKV stress run, identify an implementation or environment
   change genuinely allowed by the unchanged constraints. Faster writer copies
   alone cannot resolve the observed service-sized excess. Additional required
   browser coverage must not replace the failed Chrome acceptance gate.
3. Continue a concrete open implementation from M-04/M-08/M-09/N-08 in the full
   audit while the Chrome repeat condition remains unresolved; inspect its last
   failed hypothesis before choosing a different one. Keep broader stream and
   metadata preservation, real encoding, CPU fallback, image/document coverage,
   scaling, compatibility and release/reproducibility gates in scope.

For every experiment, record hypothesis, exact change/input/settings, result,
decision, cleanup and next action BEFORE starting another experiment. Retain
failures; never replay an expensive test solely because chat context was lost.
Update this short file plus the manual block of [TESTED.md](TESTED.md) and the
[full audit](REMAINING_WORK.md) after meaningful cycles. Preserve older history.

## Safety and evidence boundaries

Headless only; no Docker; no unrelated application/service termination. All
generated media, profiles and scratch stay in approved repository directories
and disposable owned data is removed in finally. Preserve test.mkv exactly.
The saver screen's six owned source/output pairs and both run profiles/runtimes
were removed according to the retained cleanup receipts. No conversion, browser
launch or test.mkv mutation was performed by the attribution reconciliation.
Headed/manual and native-picker/external-drive coverage remain unverified.
