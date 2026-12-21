# Within

Project continuation: start with [the compact current checkpoint](CURRENT_STATUS.md).
The full requirement audit and immutable test evidence remain authoritative;
the project is not yet complete.

Within is a privacy-first file converter for current Chromium browsers. User
files are processed inside a dedicated browser worker and written directly to a
destination selected with the File System Access API. The hosting service
delivers only application code, static assets, and WebAssembly; it has no upload
or conversion endpoint.

For FFmpeg conversions, Read and Read throughput use bytes actually returned
by the local input bridge, including rereads after a seek. Media progress
uses the engine's observed timeline separately. If that clock cannot give a
meaningful estimate, the UI leaves the ETA unavailable. When a format requires
a staged output, the final copy reports its own bytes, throughput and estimated
copy time. It shows finalization with no ETA while committing the destination.
Reaching input EOF or writing the last chunk doesn't show 100%; only a
successful save does. The progress bar scales a fixed-width fill rather than
animating the layout width, and exposes a numeric value to assistive technology
only when the percentage is known. The live metrics keep their natural height.

PDF input, PDF output, and PDF tooling are intentionally out of scope.

DOCX-to-HTML is a private localhost qualification candidate, not a published
conversion. It streams main-document paragraphs, bounded horizontal/vertical
table merges and supported inherited emphasis into escaped static HTML.
Numbered/bulleted lists now retain supported labels, levels, instance continuation,
restarts, start overrides and paragraph-style inheritance. Explicit numbering-symbol
bold, italic, underline, strike and RGB/theme color apply to the marker only;
underline patterns normalize to single. Numbering uses a
1 MiB metadata-part cap, 1,024 definitions/instances and nine levels; counters
do not grow with paragraph count. Original marker fonts, tab/indent geometry,
picture/legacy markers and other numbering systems are not fully reproduced.
The [styled-marker control](evidence/2026-12-08T00-34-11-104Z-docx-html-qualification.json)
independently validated 13 styled markers in each of four byte-identical
headless outputs, including recovery after cancellation and write rejection.
Explicit HTTP/HTTPS/mailto links, escaped tooltips and bookmark positions are
preserved without fetching targets. Unsafe, relative and package targets retain
inactive display text. Navigation has no-referrer/noopener protections; following
an external link is a separate user action. Relationship metadata caps at 1 MiB,
4,096 entries and 1,024 links; bookmark names and references each cap at 4,096.
Nested links are rejected; frame/history/document-location hints, field-code links
and Word's missing-bookmark fallback are not reproduced. This increment passed a
small headless Chrome158 production repeat/cancel/write-error/recovery control:
four identical211,913-byte HTML outputs from a genuine Word package, independently
validated links/bookmarks/text/emphasis,84.24MiB whole-tree peak and30.62MiB maximum
cleanup delta. Current-model scaling also passed three repeats at both9.46MB and
148.39MB input, plus one148.39MB repeat in a clean Chrome session. All148.68MB
large outputs are identical and every paragraph/link was independently checked;
whole-session peaks187.27/184.85MiB, max cleanup69.69MiB, unchanged250/96MiB gates.
See [the measured scaling series](evidence/2026-11-20T11-46-04-089Z-docx-hyperlink-scaling-series.html).
This is not a universal-flat-memory, leak-free or speedup claim. It remains
private; other browsers and native-picker/external-drive qualification are open.
The private converter also preserves direct and inherited run text colors.
It resolves bounded internal RGB theme palettes and document color mappings,
including HSL tint/shade (legacy Word rounding may differ slightly). Unresolved colors use the saved RGB when available;
automatic color uses browser text color. Theme and settings metadata each cap
at 1 MiB. Only generated color values enter HTML; no external theme is fetched.
The private worker also preserves [Word run highlighting](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.highlight?view=openxml-3.0.1)
from document defaults, paragraph and character styles, and direct formatting,
including explicit clears. [Solid run shading](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.shading?view=openxml-3.0.1)
uses the same inheritance chain and the bounded package theme/RGB resolver.
Highlighting overrides run shading; clearing highlighting exposes the applicable
shading. Solid paragraph shading colors the HTML paragraph or heading, without
recreating Word's exact paragraph extent. Direct table backgrounds apply to
HTML cells, with row exceptions and cell overrides. Nested tables resolve
their own properties. Vertically merged cells keep the anchor cell's color;
conflicting continuation colors are disclosed, not rendered as separate bands.
The private implementation also resolves default and named table-style inheritance,
including supported row/column banding, edge rows/columns and corner colors
selected by the table's look settings. Named and 12-bit packed row/cell
condition masks can select these solid fills; named attributes take priority
over the packed mask, and disabled regions stay disabled. It follows
[Word's conditional precedence](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/14452bbe-be4d-4dbb-90e6-3d23ae9361bc);
inferred last-column effects require a declared grid. Generated static CSS
applies the last-row color without buffering the table. Exact Word table
extents, patterned/automatic shading, list-marker backgrounds, paragraph
condition masks, and non-fill table-style effects are omitted. No original CSS
is emitted. See [named condition attributes](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.conditionalformatstyle?view=openxml-3.0.1)
and [Word's named-versus-packed rule](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/ae9b02e2-eea5-4af1-825a-aaae9e79496c).
The [inherited table-style test](evidence/2026-12-12T00-29-48-751Z-docx-html-qualification.json)
verified all 12 computed cell colors from a saved HTML fragment, including the
final-row rule and explicit cell clear, with four byte-identical headless saves.
This is a private formatting check, not full Word layout or route qualification.
The [explicit mask test](evidence/2026-12-12T01-23-02-911Z-docx-html-qualification.json)
verified six declarations in an actual DOCX and 12 computed colors in the
saved HTML, including named-over-packed corner and band precedence.
The [private shading and recovery test](evidence/2026-12-11T10-43-14-425Z-docx-html-qualification.json)
validated all 14 formatting segments in four real headless Chrome saves.
The [combined paragraph and run shading test](evidence/2026-12-11T10-52-35-127Z-docx-html-qualification.json)
also verifies six paragraph/heading backgrounds and alignment cases.
The [table shading test](evidence/2026-12-11T11-01-47-136Z-docx-html-qualification.json)
independently validates seven cell cases, nested structure and a flushed
row-span patch in four headless Chrome saves.
The private converter preserves [Word run alignment](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.verticaltextalignment?view=openxml-3.0.1)
as semantic HTML superscript/subscript. It resolves document defaults, named
paragraph and character styles, and direct values; an explicit baseline resets
an inherited shift. Exact Word font sizing and custom raised/lowered positions
are not reproduced. A [combined small headless Chrome test](evidence/2026-11-21T17-38-18-177Z-docx-html-qualification.json)
verified colors, paragraph alignment, and run vertical formatting together,
including exact repeat/recovery output, cancellation and write-failure cleanup.
The complete Chrome process tree peaked 83.29 MiB above the stable blank.
This does not qualify larger files for these formatting features, native-picker
destinations, or the public route.
Fonts, exact page/table
layout, graphics and ancillary parts are not fully
preserved; the UI discloses those limits. Paragraph outline/heading inheritance
and supported document-default/paragraph/character-style emphasis are implemented
with 1 MiB metadata, 1,024-style and 64-level safety bounds. The new emphasis
increment passed two fresh normal-service Chrome sessions: 30 production jobs,
26 independently validated outputs, including six 141.87 MB DOCX to 139.76 MB
HTML conversions. Whole-Chrome peaks were 116.29/124.89 MiB and scaling cleanup
maxima 53.31/58.93 MiB (unchanged 250/96 MiB limits). Native fixtures verify
effective emphasis per text segment, headings and table cells; cancellation,
write-error/recovery, privacy and owned cleanup pass. This remains private, not
full Word appearance, native external-destination, broader-browser or media/10 GB
qualification. See `evidence/2026-11-07-docx-emphasis-repeatability.json`.

The distinct November16 numbering control produced four identical 227,399-byte
HTML outputs from a real 37,964-byte Word package, with all 18 expected
label/text/level cases independently validated. Three same-page repeats plus
payload cancellation, injected write failure and recovery passed at 83.30 MiB
sampled complete-Chrome peak and 20.66 MiB maximum per-run cleanup over loaded
idle. The owned fixture/output/profile scratch was removed. This is a small
private control, not new scaling, full Word layout, speedup or public-route
qualification. See `evidence/2026-11-16T14-24-12-204Z-docx-html-qualification.json`.

Historical earlier outline-only build FAILED
the unchanged cleanup-recovery gate (110.43 MiB above loaded idle versus 96 MiB).
Four style-referencing conversions completed correctly, including 141.87 MB DOCX
to 139.76 MB HTML; primary whole-Chrome memory was 143.29 MiB. A changed, perturbing
allocation diagnostic did not reproduce the cleanup failure; it is not evidence
of a converter fix. The previously unreached real python-docx heading fixture now
passes three production-browser conversions with independent heading/content
validation, payload cancellation, write-error/recovery and cleanup, at 50.29 MiB
whole-Chrome peak. This small control does not qualify large-file cleanup, full
font/style/list/layout fidelity or public support. See
`evidence/2026-11-07-docx-outline-first-control-analysis.json`,
`evidence/2026-11-07-docx-cleanup-diagnostic-analysis.json` and
`evidence/2026-11-07T03-28-03-106Z-docx-html-qualification.json`.
Outline interpretation follows the documented
[outline-level](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.outlinelevel?view=openxml-3.0.1)
and [style-base](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.basedon?view=openxml-3.0.1)
rules; HTML headings reflow rather than reproducing Word appearance.
Supported emphasis follows the documented [style ordering](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runstyle?view=openxml-3.0.1)
and [toggle-property rules](https://python-docx.readthedocs.io/en/latest/dev/analysis/features/text/font.html#toggle-properties).
Direct overrides are absolute; underline patterns/colors normalize to single.

Earlier source-pinned controls below remain historical evidence, not acceptance
of the current inherited-emphasis build. Two clean Chrome sessions each produced
three 139.8 MB HTML outputs from genuine 140.6 MB DOCX inputs, plus three 8.7 MB
outputs. Independent streaming validation compares every ordered paragraph;
whole-tree memory peaks were 173.39 and 157.01 MiB with stable cleanup readings.
The second session's overall control failed because its cancellation observer
missed a fast completion; that failure remains recorded. A changed in-page
real-payload cancellation/write-error/recovery control passes at 69.77 MiB.
These earlier OPFS controls are not full route, native-destination, complex
OOXML/layout, broader-browser or media/10 GB qualification.
See `evidence/2026-11-06T21-36-55-127Z-docx-html-qualification.json`,
`evidence/2026-11-06T21-40-53-256Z-docx-html-qualification.json` and
`evidence/2026-11-07T02-01-08-508Z-docx-html-qualification.json`.

The real handle-writer test now also passes three repeats at each size plus
cancellation/write-failure recovery. On identical inputs/settings and exact
output hashes, private DOCX HTML's asynchronous file-stream writer reduces the
observed large median from 9.194 s to 7.268 s (20.9%); measured whole-Chrome peaks
were 185.93 MiB before and 105.00 MiB after. It removes the unnecessary bridge
worker and its 266,272 shared-buffer bytes for this naturally asynchronous route.
This is a sequential fresh-session comparison, not randomized interleaved A/B,
causal attribution of every memory-byte difference, or universal fastest proof.
Both tests use the production writer with real OPFS-backed file handles; native
save-dialog/external-drive coverage remains unverified. No route is promoted.
See `evidence/2026-11-07T02-15-56-367Z-docx-html-qualification.json` and
`evidence/2026-11-07T02-22-59-206Z-docx-html-qualification.json`.

The private route also preserves standard horizontal and vertical table merges.
It keeps only active merge metadata and patches a five-byte row-span field in
place if the table header has already been written; it does not stage a row or
table. Vertical continuations must have matching columns and no visible content.
Legacy horizontal merges, cell sizing, and exact Word table layout are not
reproduced. The small headless control verified the patch and subsequent writes
but is not a full layout, scaling, or public qualification result. See
`evidence/2026-11-07-docx-vertical-span-verification.json`.

The private DOCX route also preserves supported paragraph alignment from
document defaults, paragraph styles and direct properties. Leading and
trailing edges account for right-to-left paragraph layout, without applying
a new text-order override. Specialized justification falls back to the
leading edge with a warning. Word line wrapping, justification spacing, list
tabs and complex-script shaping are not reproduced exactly. The alignment
oracle and build passed; browser verification of alignment is still pending.
See `evidence/2026-11-21-docx-paragraph-alignment.json`.

The route's recorded memory evidence is from Chrome tests, not a live memory
measurement or certification of every current browser/version. The installed
Edge156.0.4314.58 refresh independently validates five representative small-file
conversions, bounded I/O, privacy and cleanup; it does not establish Edge stress,
native-picker or complete-process memory acceptance. See
`evidence/2026-11-06T19-56-35-166Z-edge-installed-conversions.json` (after the
memory-scope wording fix); the earlier failed validator-PATH attempt is retained.

SVG-to-PNG is temporarily withheld from the public selector and support catalogue.
The shipping renderer lacks an explicit Wasm maximum; the private source-built
replacement still fails strict alpha and current whole-Chromium memory checks.
Localhost qualification remains available, and lossless compression of an SVG
file is not rasterization. Historical SVG results below remain historical, not
current release qualification. SVG optimization and qualification remain required
unfinished work; this safety gate does not complete the project. See
`evidence/2026-10-29-svg-publication-gate.json` and `REMAINING_WORK.md`.

### Framework security bootstrap

Use `npm run dev`, `npm run build`, and `npm run start`. Their small Node wrapper
applies an idempotent, hash-pinned compatibility banner to the exact installed
`@vercel/og`1.0.3 Node entry, including after `npm ci --ignore-scripts`. Unknown
or modified package code fails closed. The banner supplies module-local CommonJS
bindings and resolves HarfBuzz's Wasm from its declared dependency; it does not
change globals, the serializer, codecs, or converter engines. The upstream
MPL-2.0 package and license remain intact. Patch source is in
`scripts/lib/og-node-bootstrap-patch.mjs`.

The consumer-scoped overrides retain Vinext0.0.50, select OG1.0.3/Satori0.33.5,
and pin Satori's standalone fflate to0.7.5. Actual embedded serializer tests prove
the SVG escaping correction; source maps show that fflate's vulnerable ZIP64
functions are absent from both OG bundles. A fresh2026-10-29 lock audit reports
zero findings, not a blanket security or conversion-memory certification.
`evidence/2026-10-29-og-security-after-audit.json` records the audit. All20 public
converter Wasm hashes are unchanged. Framework diagnostics are synthetic tool
tests, never a server-side path for converting selected user files.

### SVG execution diagnostics

SVG jobs have a four-byte atomic cancellation flag. The UI can set it while the
raster worker is busy; the worker checks it between inspection, initialization,
parsing, rasterization, PNG encoding and bounded writes. A synchronous native
call cannot be interrupted mid-call. Cancellation stops the next phase and
uses the ordinary destination abort/cleanup path; it is not instant termination.

`svgExecutionResources` records scalar metadata from the actual destination.
The shared direct writer allocates256KiB payload+4096 error+32 control bytes,
plus the separate4-byte cancel flag:266276 bytes and two known job workers while
open. Confirmed close/abort reduces the known active worker count to one, but
does not pretend the still-reachable shared buffers were garbage-collected.
An unverified abort reports the destination worker count as null. These counters
never replace complete Chromium-process-tree private-memory measurements.

`node scripts/test-reproduced-svg-stress.mjs --execution-diagnostic` is a separate
private-engine recovery diagnostic: real UI cancellation during rasterization,
direct write failure, and same-page retries with independent exact8M RGBA
validation. It keeps the early30-second stable-blank collection and the final
strict baseline/250MiB assertions. If no stable baseline exists, primary memory
is null and the terminal verdict fails, even if functional cases passed. It does
not promote an engine or certify full SVG stress, effects, OOM or native OS-picker
coverage. Ordinary OPFS/direct qualification still stops before conversion when
the early baseline gate fails. Public Wasm bytes are unchanged; the public SVG
module's missing explicit maximum/source-build alignment remains an open issue.

`--effects-diagnostic` selects the distinct3000x2000 mask/seven-primitive filter
fixture. Its SVG source and independent Chromium/Canvas2D reference are generated
in owned scratch, with explicit hash comparison to historical manifests; no
shared fixture manifests are overwritten. Native RGB24 SSIM must be at least0.99,
fixed before the test. This is not an exact-pixel claim or a memory waiver.

If SVG parsing/rendering/encoding fails, both native object releases are attempted
without replacing the primary exception with a destructor exception.
`svgReleaseObservation` reports attempted objects and failed releases, not proof
of deallocation. `svgRuntimeFailure` retains only bounded native RuntimeError
message/stack diagnostics (256/4096characters) and its last observed phase, not
arbitrary SVG/parser content. Failed jobs abort the destination and the ordinary
application lifecycle discards the worker. A native trap does not by itself
establish OOM; failed releases do not establish that linear memory was freed.

Large-file jobs using browser-private temporary storage require a normal browser
window. Chromium can keep Private/Incognito filesystem contents in RAM; those
modes are not qualified for large-file OPFS staging. This is separate from the
site's privacy promise: files remain on the device in a normal window too.
The original-file qualification harness can verify actual disk backing with
`--persistent-opfs-context`: a fresh repository-owned normal profile and an
independent 64-byte on-disk canary, removed in `finally`. API success alone is
not treated as proof. This does not imply that pending large-file gates pass.

## Bounded AIFF source inspection

The source panel detects AIFF/AIFC metadata headers even when they follow the
audio (`SSND`) chunk. It seeks past audio and tag payloads rather than reading
them; the scan is limited to 256 chunks and 256 KiB of cumulative reads. FORM
boundaries and odd-byte padding are checked. Real AIFF/AIFC inputs with trailing
ID3 were verified in the production UI using 70/82 bytes of file reads, each
slice at most 22 bytes. See
`evidence/2026-10-26T08-58-54-893Z-aiff-tail-inspection.json`.
Detecting a tag is not a claim that the selected destination preserves it;
destination limitations still apply. This check is not conversion, throughput,
multi-gigabyte scaling or process-memory qualification.

## Leading ID3 in MP3 and ADTS AAC

The source panel reports common text-frame and embedded-artwork declarations
from the first plain ID3v2.3 or ID3v2.4 tag without reading text values or
artwork payloads. The tag scan is limited to 64 ten-byte frame headers;
the entire inspector reads at most 4,874 bytes for MP3 and 874 for ADTS.
Extended, unsynchronized and other unsupported tag layouts are not classified.
A declaration does not establish decodability or destination preservation.
See the [headless production UI check](evidence/2026-12-11T19-01-42-041Z-leading-audio-id3-declarations.json).

## Ogg Vorbis and Opus comment declarations

The source worker looks for common text fields and the
[`METADATA_BLOCK_PICTURE` tag](https://wiki.xiph.org/index.php/VorbisComment)
in the first Vorbis or Opus comment packet. It follows up to eight consecutive
pages from the same logical stream and checks up to 64 field lengths and short
prefixes. The extra scan reads at most 4,001 bytes, without buffering the
comment packet, revealing text values, decoding pictures, or following links.
The regular duration tail scan stays bounded and begins after the comment
pages when their framing is recognized. Multiplexed or chained metadata,
legacy picture fields and malformed or over-budget comment declarations are
not classified. Source disclosure does not imply that a destination preserves
the metadata. Packet structure follows the
[Vorbis comment specification](https://www.xiph.org/vorbis/doc/v-comment.html)
and [RFC 7845](https://www.rfc-editor.org/rfc/rfc7845.html#section-5.2).
The [headless production check](evidence/2026-12-11T23-12-19-240Z-ogg-comment-declarations.json)
independently verified both tagged files and confirmed that neither picture
value was read by the inspector.

## Matroska attachment preview

Before conversion, the MKV/WebM preview can list up to eight attachments
by declared type and size. It uses a leading section or a verified
[Matroska attachment header](https://www.rfc-editor.org/rfc/rfc9559.html#section-5.1.6)
at the indexed offset. No filename or image is displayed. The 64 KiB
total inspection budget includes at most 64 section elements. The
attachment parser skips over filenames and file bodies; a leading
header window may already contain some of those bytes. An incomplete,
conflicting or over-budget list is omitted, not reported as empty.

In the [public preview check](evidence/2026-12-20T18-48-06-737Z-mkv-publication-ui.json), the original
video declared a 25,923-byte PNG. MPEG-4 Part 2 and M4A leave it in the
source only. FLAC and MP3 check the picture before copying the first
eligible cover; a declared type alone does not guarantee preservation.

## Chapters before you save

When a destination drops detected chapters, the plan warns you before
conversion. For an eligible H.264/AAC container copy, **Switch to MKV**
offers the existing Matroska remux. For a batch, every file must qualify.
Switching clears the old destination and does not start a save. “Native
check” means the browser's muxer must still verify compatibility.

The inspector checks MP4-family chapter lists (up to 32 entries), linked
QuickTime text chapter tracks and bounded Matroska/WebM chapter headers.
It skips title bytes and stays within the existing 64 KiB inspection budget.
A missing declaration does not prove the source has no chapters. A
Matroska header does not establish the count or validity of its contents.
See the [verified examples and limits](TESTED.md#chapter-aware-container-copy).

## Track languages in source inspection

The source panel lists declared languages by inspected stream. Matroska and
WebM expose languages for the video, audio and subtitles found in the first
64 KiB. MP4, M4A, 3GP and QuickTime expose them for inspected audio, video and
recognized subtitle tracks within a total read budget of 64 KiB. Extended tags take precedence:
[Matroska LanguageBCP47](https://www.rfc-editor.org/rfc/rfc9559.html#section-5.1.4.1.20)
and [QuickTime/ISO-BMFF elng](https://developer.apple.com/documentation/quicktime-file-format/extended_language_tag_atom).
QuickTime numeric codes are mapped only for the QuickTime brand. If the
scanner cannot read an overriding tag within its limits, it does not guess
from the fallback field. Missing and unspecified languages are not displayed.
The preview shows at most 16 tags plus an overflow count. It describes the
source; it does not select an output track or guarantee language preservation
in the destination.

For MP4, MOV and 3GP, the same source panel reports declared video display
rotation, pixel aspect and color when present and unambiguous within that
budget. Coded dimensions are shown separately from the
[track display matrix](https://developer.apple.com/documentation/quicktime-file-format/matrices).
Color comes from the container's `colr` declaration, not the codec bitstream;
the QuickTime `nclc` form does not provide an explicit range. These are input
facts, not promises that the selected output retains them.

For Matroska and WebM, the source panel distinguishes coded resolution,
visible size after container cropping, and declared display size or aspect
ratio. It also shows explicit color fields and recognizes flat rotation
without treating spherical projection or a flip as a simple rotation.
These fields use the existing header scan without extra file reads.
See [Matroska display geometry](https://www.rfc-editor.org/rfc/rfc9559.html#section-5.1.4.1.28.12)
and [projection](https://www.rfc-editor.org/rfc/rfc9559.html#section-5.1.4.1.28.41).

When the bounded scan finds a rotation, the conversion plan distinguishes
the selected route's treatment of rotation metadata from its treatment of
video pixels. FLV, MPEG-TS, AVI, and OGV stream-copy routes can drop display
rotation without rotating the video itself. A compatible MOV stream copy
can preserve rotation as metadata. Non-simple transforms and unverified
fields are identified without promising that the output will retain them.
Source inspection may refine the default route, but it does not override a
destination the user already selected. [FLV/MOV output check](evidence/2026-12-08-destination-presentation.json)
and [AVI/OGV output and selection check](evidence/2026-12-08-avi-ogv-rotation-and-selection.json).

ISO-BMFF subtitle inspection recognizes `tx3g`, `wvtt` and `stpp` sample
descriptions, not generic QuickTime chapter text. Declaring an ISO WebVTT
track does not make its packet framing interchangeable with other containers.
The planner distinguishes an unsupported Matroska timed-text copy, a
subtitle that still needs native verification, and existing profiles that
exclude subtitles. No new subtitle conversion route is advertised.

Local qualification can extract one explicitly selected `tx3g` track
from non-fragmented MP4, MOV or 3GP as a standalone WebVTT. The app shows
only unambiguous track IDs and doesn't guess which language to extract.
Cue text and timing are retained; styling, positioning and language or
default/forced metadata are not copied. Small headless Chrome controls for
[MP4](evidence/2026-11-21-timed-text-mp4-browser-control.json) and
[MOV/3GP](evidence/2026-11-21-timed-text-mov-3gp-browser-controls.json) passed
repeat, cancellation, write-rejection/recovery, exact output, and full-tree
memory checks using real file handles inside an owned browser test directory.
A [physical 4.57 GB MP4 control](evidence/2026-11-21-timed-text-physical-co64-mp4-browser.json)
also passed with 6,144 selected payloads beyond 4 GiB. Each complete browser
extraction read about 1.91 MB, and peak whole-tree memory was 70.77 MiB above
blank. Small MP4 also passed in installed headless Edge, Brave, and Opera GX
with the same output oracle, failure recovery, and complete-tree limits.
[Installed-browser receipt](evidence/2026-12-08-timed-text-installed-browser-matrix.json).
Separate normal-service headless Chrome runs also passed with physical 64-bit
subtitle offsets in [4.57 GB MOV](evidence/2026-12-08-timed-text-physical-co64-mov-browser.json)
and [4.68 GB 3GP](evidence/2026-12-09-timed-text-physical-co64-3gp-browser.json).
All ten complete outputs matched the independent cue oracle; each extraction
read under 1.93 MB from its source. These results do not qualify full video
conversion, near-10GB, native-picker/external destinations, larger files on
other browsers, or standard Opera. The routes stay private.

## Tested storage-error recovery

A real production-browser FLAC-to-Opus test exhausted a deliberately limited
OPFS origin quota after 1,043,199 output bytes. No writer-error injection was
used. The partial file was deleted, the worker recovered, and restoring the
default quota allowed a same-page conversion preserving the tested audio,
25 tags, repeated values and PNG cover. Complete-Chrome incremental private
memory peaked at 186.27 MiB. Evidence:
`evidence/2026-10-26T10-20-39.819Z-audio-metadata-fidelity-result.json`.
This covers browser-controlled origin quota, not physical disk exhaustion,
OS permission revocation, the native destination picker or large-file promotion.
The test override is reset in `finally` and is not used by the application.

The observed browser-storage write failure now displays a plain-language
explanation with its exact native diagnostic under closed “Technical details.”
The changed UI's expand/collapse and same-page recovery were verified headlessly
at 203.02 MiB whole-Chrome incremental private memory; normal Chrome services
and the 250 MiB formula were unchanged. Evidence:
`evidence/2026-10-26T14-16-54.324Z-audio-metadata-fidelity-result.json`.
This is small-case UI/recovery evidence, not large-file qualification.

### Native destination sign-off

Headless tests exercise real browser file handles through an injected picker.
They do not operate the OS Save dialog. For a human-led check, use the regular
local production page without `?test=1`, an unchanged Chromium profile,
and the tracked `fixtures/data/sample.csv` input. Record the browser
edition/version and the Git commit of the production build you actually
opened. Do not use `test.mkv` or a personal file.

Use a new disposable folder inside this repository's `work` folder.
Create it yourself and copy the tracked
`fixtures/data/native-picker-sentinel.tsv` into it as `keep-existing.tsv`.
There should be no other files there. In the repository terminal,
set `$nativeSaveFolder` to the absolute folder path and run:

```powershell
node scripts/verify-native-destination.mjs before project "$nativeSaveFolder"
```

1. Select CSV → TSV, open **Choose destination file**, and cancel. Confirm
   there is no selected destination and conversion stays disabled. Reopen
   the dialog, choose `sample.tsv` in the test folder, check the name shown
   by the app, and convert.
2. Start again from a fresh file selection. In the real Save dialog, select
   the disposable `keep-existing.tsv`, then cancel the dialog or decline the
   overwrite prompt if one appears. Record which action you observed. Reopen
   the picker, choose `retry.tsv` in the same folder, and convert.
3. Run the `after` check below. It independently compares both outputs to
   the hand-authored tab-separated bytes (including quoted newline, quotes,
   Unicode and line endings), plus the unchanged CSV and marker. Keep the
   terminal receipt, not copies of the media or screenshots of directories.
4. Remove only those three disposable files that you created. Run the
   `empty` check while the same folder still exists, then remove the empty
   folder. Record actual UI behavior beside the `before`, `after`, and
   `empty` receipts; the matching folder IDs help link all three. The
   verifier is read-only and cannot observe or certify dialog actions.

```powershell
node scripts/verify-native-destination.mjs after project "$nativeSaveFolder"
# After removing only the three proof files:
node scripts/verify-native-destination.mjs empty project "$nativeSaveFolder"
```

Repeat only if you explicitly choose a new disposable local folder
outside the repository, such as on an external SSD. Use `second`
instead of `project` for all three verifier commands. A different
path root is noted separately; the verifier does not infer a different
physical drive from the label. Don't use a network-mounted location.
The public CSV check does not qualify withheld routes, job cancellation,
mid-write permission loss, or full-process-tree memory.

For the private timed-text routes, serve the production build on loopback
and manually open `/?timed-text-picker=1` without `test=1`. It adds only the
matching private WebVTT choice for MP4, MOV or 3GP, labeled “local
qualification”; it uses the normal native Save dialog and direct writer.
There is no fault injection or automatic test-storage output in this mode.

For a small MP4 sign-off, decode `inputBase64` from
`fixtures/media/timed-text-picker-small.json` into a disposable MP4 in a
new repository-local `work` subdirectory. Verify `inputSha256`, select the
local WebVTT route and track **3 (spa)**, cancel the first dialog, then
choose a disposable `.vtt` destination and retry. Compare the file to
`expectedVtt` byte-for-byte; the cue from track 2 must be absent. Remove
the generated MP4 and VTT after validation. This is still a manual
checklist, not a claim that the native dialog has been tested.

## Verified public routes

The selector and published matrix are generated from
`lib/capability-registry.ts`. A route is visible only when its implementation,
independent output validation, three-run repeatability check, cleanup check, and
complete-Chromium memory profile have passed. The current registry publishes 406
routes:

The published catalogue mounts at most 24 display cards at a time. Search
(format, extension, category or route ID) and keyboard-accessible pagination
retain every published route in registry order; this does not change the
conversion selector or promote private codecs. Historical profile evidence is
not a claim of fresh whole-project certification after a UI/browser change;
current release gaps are tracked in [RELEASE_BLOCKERS.md](RELEASE_BLOCKERS.md).

| Category         | Verified routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Largest tested source |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------: |
| Compression      | bytes -> GZIP/BZIP2/XZ; GZIP/BZIP2/XZ -> bytes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |         270,593,081 B |
| Archives         | TAR -> TAR.GZ/TAR.BZ2/TAR.XZ; TAR.GZ/TAR.BZ2/TAR.XZ -> TAR; ZIP -> TAR/TAR.GZ; TAR/TAR.GZ -> ZIP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |         270,592,763 B |
| Subtitles        | MKV (selected UTF-8 SubRip track) -> SRT; SRT <-> WebVTT; SRT/WebVTT -> ASS/TTML; ASS/TTML -> SRT/WebVTT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |         2,958,573,265 B |
| Documents        | TXT -> DOCX, ODT, or safe preformatted HTML; DOCX/ODT -> visible TXT; Markdown -> HTML; HTML -> visible TXT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |         143,850,123 B |
| Ebooks           | TXT/Markdown -> valid reflowable EPUB; EPUB -> spine-ordered visible TXT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |         141,110,000 B |
| Spreadsheets     | XLSX/ODS -> first-visible-sheet CSV                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |         135,267,834 B |
| Presentations    | PPTX/ODP -> slide/page-ordered TXT                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |         135,296,355 B |
| Structured data  | CSV <-> TSV; CSV/TSV <-> JSON/NDJSON; NDJSON <-> JSON; XML -> NDJSON                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |         293,633,883 B |
| Images           | PNG/APNG/JPEG/WebP/GIF/AVIF/BMP to implemented PNG/JPEG/WebP/BMP/ICO/JPEG XL destinations; PNG/APNG/JPEG/WebP/GIF/BMP to AVIF; animated GIF or WebP to APNG; animated PNG/APNG or WebP to GIF; animated PNG/APNG or GIF to WebP; animated PNG/APNG, GIF, WebP, AVIF, or JPEG XL to all-frame PNG ZIP; JPEG XL to PNG; TIFF to PNG or multipage PNG ZIP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |          50,374,456 B |
| Video/container  | MP4/MOV/3GP/MPEG-TS/FLV/AVI/WebM/OGV -> lossless-copy MKV for certified codec sets; MKV/MP4/MOV/MPEG-TS -> raw HEVC for certified HEVC video; MKV/MP4/MOV/AVI/MPEG-TS -> raw MPEG-2 M2V for certified MPEG-2 video; raw M2V -> MPEG-TS; MKV/MP4/MOV/AVI/3GP -> raw MPEG-4 Part 2 M4V; raw M4V -> MP4; AV1/VP8/VP9 MKV or WebM and AV1/VP9 MP4 -> IVF elementary video; Theora/Vorbis MKV -> lossless-copy OGV; AV1/VP8/VP9 plus Opus/Vorbis MKV/MP4 -> lossless-copy WebM; MKV/MP4/MOV/AVI/MPEG-TS/FLV -> lossless-copy MP3 when the source contains MP3 audio; MKV/MP4/MOV/3GP/MPEG-TS/FLV -> raw AAC when the source contains AAC audio; MKV/WebM/OGV -> Ogg Vorbis when the source contains Vorbis audio; MKV/WebM -> Ogg Opus when the source contains Opus audio; 3GP/AMR-NB -> lossless-copy raw AMR-NB; MKV/MP4/MOV/3GP/MPEG-TS/FLV with AAC, AVI with MP3, OGV with Vorbis, and WebM with Opus -> WMA2 or signed 16-bit AIFF; certified MKV/MP4/MOV/MPEG-TS/FLV with AAC and AVI with MP3 -> AMR-NB; certified AVI/MP3, OGV/Vorbis, and WebM/Opus -> fragmented AAC-LC M4A; certified WebM/Opus also -> signed 16-bit WAV, FLAC, AMR-NB, MP3, or raw AAC-LC; H.264 MKV -> MP4 with AAC (5,420,421,371 B; detected high-rate openings up to 5,388,722,601 B); MKV -> video-only MPEG-4 MP4/M4A/WAV/FLAC/H.264/VP8 or VP9 WebM; MP4/MOV -> M4A/WAV/FLAC/H.264/VP8 or VP9 WebM (MOV also to MP4); 3GP/MPEG-TS/FLV -> MP4/M4A/WAV/FLAC/H.264; AVI -> MP4/OGV/WAV/FLAC; OGV -> VP8 or VP9 WebM/WAV/FLAC; raw H.264 -> MP4/VP8 or VP9 WebM; raw HEVC -> VP8 WebM; MPEG-2 M2V -> MPEG-4 MP4/VP8 or VP9 WebM/OGV Theora |      2,964,855,971 B |
| Standalone audio | AAC -> M4A/WAV/FLAC/AIFF/AMR-NB/MP3/Opus/Ogg Vorbis/WMA2; raw AMR-NB -> WAV/FLAC/AIFF/MP3/AAC/Opus/Ogg Vorbis; AMR-WB in `.awb` -> WAV/FLAC/AIFF/MP3/AAC/Opus/Ogg Vorbis/WMA2; 3GP with AMR-NB -> WAV/FLAC/AIFF/MP3/Opus/Ogg Vorbis; M4A (AAC/ALAC), MP3, FLAC, WMA, OGG, or Opus -> WAV/FLAC/AIFF/AMR-NB/MP3/AAC where applicable; M4A (AAC/ALAC), AAC, AMR-WB, MP3, AIFF, Ogg Vorbis, or Ogg Opus -> WMA2; M4A (AAC/ALAC), AAC, AMR-NB, MP3, FLAC, WAV, WMA, or AIFF -> Ogg Vorbis; M4A (AAC/ALAC), MP3, FLAC, WMA, OGG Vorbis -> Opus; WAV -> FLAC/AIFF/AMR-NB/MP3/AAC/Opus/ALAC M4A/WMA2; FLAC -> WAV/AIFF/AMR-NB/MP3/AAC/Opus/ALAC M4A/WMA2; AIFF -> WAV/FLAC/AMR-NB/MP3/AAC/Opus/WMA2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |         220,800,108 B |

Opus-to-Ogg Vorbis is currently private/pending requalification: its previous
automatic quality-4 setting failed the additional-generation 60 dB fidelity
gate on the retained full-PCM fixture (59.77 dB). Automatic now selects the
existing quality-7 setting for this exact route; explicit quality selections and
other routes are unchanged. The interface discloses that this may be slower and
produce larger files than Balanced, and cannot restore source losses. Prior
quality-4 large-file evidence is historical, not qualification for quality 7.
Four new production-browser automatic cases (plain/repeated tags, PNG/JPEG
covers) passed full 96,000-sample comparison at 61.0654 dB, with exact metadata
and covers, in `evidence/2026-10-25T10-50-22.365Z-audio-metadata-fidelity-result.json`.
The complete Chrome peak was 189.8672 MiB incremental private memory; one loaded
phase sample was unavailable and remains null (411 valid samples). This is
small-case evidence only, not a speed claim or large-file qualification. Public
repeat/stress/cancellation/write-failure/recovery gates for q7 remain pending.

The new full-size check used the exact 147,964,541-byte, 2,300-second stereo
Opus source. With persistent bounded BYOB input, its first browser conversion
produced a genuine 65,328,275-byte Vorbis output in 59.2 seconds, with all
220.8 million decoded samples compared, all three source tags preserved, and
222.27 MiB peak full-Chrome incremental private memory. The existing noise
fixture's channel SDR criterion passed at 10.90 dB; its separately reported
PSNR was 28.51 dB, not the short tone's 60 dB criterion. The repeat gate still
FAILED at 336.65 MiB when a new owned Chrome child appeared around 180 seconds
and reached 263.59 MiB private memory itself; its subtype was not captured.
It was counted, the next conversion was cancelled, and all disposable files
were removed. See `evidence/2026-10-26T00-45-37.077Z-audio-metadata-fidelity-result.json`.
This is one validated full-size case, not three-repeat stability, public
qualification, a fastest-converter claim, or a fix for the late process.

The video matrix also includes measured H.264/AAC packet-copy routes among the
published MKV, MP4, MOV, 3GP, MPEG-TS, and FLV pairs. These routes avoid
decode/re-encode work, use bounded selected-destination writes (with private
staging only where current-browser memory or random access requires it), and explicitly
disclose container-specific metadata or stream exclusions.

**MKV → MPEG-TS** accepts at most 147,131,071 bytes per input, including
in a batch. The selector and worker enforce the same registry limit.
The direct writer groups consecutive muxer callbacks into one buffer of
at most 256 KiB and waits for each write. A seek, truncate, flush or
successful finish drains outstanding data first. The reader reuses a
256 KiB allocation and releases its stream on seek or termination.

In a [full-size diagnostic before the limit was enforced](evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats-comparison.html),
the original writer stopped at 711 MB of partial progress (+340.348 MiB
over blank). The grouped writer completed one 3,133,699,808-byte MPEG-TS
from the 2,958,573,265-byte original in 119.652 s at +182.035 MiB.
All HEVC and AAC packet counts and normalized payload hashes matched.
The container loses the source's 105.375 ms AAC trim; audio can start
early. Subtitles and cover artwork were excluded. This is a **remux**,
not a codec conversion. The repeat lost a process-memory reading, so
the larger size remains unqualified. See the [public selector check](evidence/2026-12-21T04-55-30-644Z-mkv-publication-ui.json).

The [subsequent isolated repeat](evidence/2026-12-21T05-09-53-140Z-mpeg-ts-census.html)
collected all 2,991 process-tree readings. It confirmed a memory
failure: +426.250 MiB over blank during conversion. Chrome's on-device
model service accounted for 285.746 MiB at that peak. The test
cancelled and removed the partial output. No revised public ceiling.

Windows x64 diagnostics can now use a single process list with identity
and counters together. This avoids re-opening each PID after enumerating
its parent. The [paired control](evidence/2026-12-21T05-05-42-285Z-windows-memory-census.json)
compares the opt-in observer against the existing PSAPI sampler on
one browser. It checks matching creation times, private bytes, working
sets and child exits. This is a diagnostic specific to the tested Windows
layout, not a portable browser API. The implementation uses
[SystemProcessInformation](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntquerysysteminformation)
and checks the [creation-time field layout](https://ntdoc.m417z.com/system_process_information)
against the identity obtained from GetProcessTimes. Invalid records
make a sample unavailable; they are never filled from a neighbor.
The normal observer and all previous reports remain unchanged. Run
`node scripts/report-transport-census.mjs --check` for offline replay.

The separate [native buffering experiment](evidence/2026-12-21T05-27-52-815Z-mpeg-ts-native-buffered.html)
reduced browser callbacks to one per 256 KiB before cancellation.
The full-tree peak remained above the limit (403.887 MiB). That
private engine is not shipped. The result does not establish completed
conversion speed or media fidelity. Reproduce the recorded graph and
checks with `node scripts/report-transport-census.mjs --check --buffered`.

**H.264 MKV → MP4.** For an inspected H.264 source with AAC audio, the initial selection now prefers packet copy. Every file
in a batch must qualify and be at most **5,420,421,371 bytes** (5.42 GB). This is
not an HEVC route. Audio is retained, including per-track AAC startup
trim and language tags; subtitles, chapters, attachments and unsupported
metadata are excluded. Players must support fragmented MP4 and edit lists.
The MPEG-4 Part 2 option is a separate, lossy video-only encode.

**Files with unusually large opening frames.** The normal 2 MiB timing
check could not establish the first decode timestamps in a
[33.9 MB example](evidence/2026-12-21T11-00-57-365Z-mkv-avc-mp4.json).
The [picker and offline checks](evidence/2026-12-21T16-47-15-921Z-mkv-avc-mp4.json) now
cover a separate MP4 probe of **5,000,000 bytes**. It requires one
H.264 video track and an MKV of at most **5,388,722,601 bytes**.
The worker checks every file independently, including mixed batches.
If the detected opening already reaches 5,000,000 bytes, MP4 copy
is unavailable. If timing is still ambiguous in FFmpeg the save stops;
no guessed frame times or automatic lossy fallback. MOV and 3GP
retain the original 2 MiB check.

The scan examines one known-size Matroska cluster, starting only if the first
video SimpleBlock is visible in the header scan and its payload is at
least 256 KiB. It warns if up to seven unlaced video blocks already
fill the 2 MiB budget. It skips payloads by offset, checks at most
24 headers of up to 23 bytes and shares the existing 64 KiB inspection
limit. Lacing, block groups, unknown sizes and later bitrate changes
can prevent advance detection. A failed copy retains the native
diagnostic under **Technical details**.

Both [reproducible variants](evidence/2026-12-21-avc-wide-ci.json) share one JS loader.
Only the selected Wasm file loads for a conversion. If you need both
offline, first use each type of input while online. The `mkv-avc-mp4`
engine uses FFmpeg's MP4 muxer, a fixed 32 MiB
unshared Wasm heap and one worker. AVIO reads, writes and peak queued
data are bounded to 256 KiB each. A callback copies the suspended
Wasm view into one reusable output buffer. Input can advance during
the write, but the next handoff waits for the selected destination
to finish. Progress counts acknowledged bytes only. Truncate, flush,
close and cancellation wait for the outstanding operation. No complete
output is materialized or staged for a second save.

The [high-rate production run](evidence/2026-12-21T16-51-32-452Z-avc-wide-release.html) produced
three identical 5,389,027,555-byte MP4s in 83.92, 110.63 and 116.88 s.
Two followed cancellation and destination rejection beyond 4 GiB.
Peak private memory over blank Chrome was 173.78 MiB during the jobs,
344.52 MiB between jobs. All media and the browser profile were removed.
Recheck the [recorded results](evidence/2026-12-21T16-51-32-452Z-avc-wide-release.json) with
`node scripts/report-avc-wide-release.mjs --check`.

The [matched comparison](evidence/2026-12-21T11-27-01-533Z-mkv-avc-mp4-write-pair.html)
on 163,327,853 bytes recorded an 8.02% median reduction in paired
engine time. The new writer won three pairs and lost one by 23.74%.
This is not a general speed guarantee. The [earlier release runs](evidence/2026-12-21T11-35-50-987Z-mkv-to-mp4-avc-stress.html)
included six identical MP4s, cancellation and a rejected write. Peak
incremental Chrome private memory was 141.375 MiB at the former limit.
See the [original release](evidence/2026-12-21T10-37-40-091Z-mkv-to-mp4-avc-stress.html)
and [two independent builds](evidence/2026-12-21-mkv-avc-mp4-build.json).
To rebuild with the pinned Emscripten toolchain use
`npm run build:mkv-avc-mp4` on Linux. This requires no Docker.

At the [current production limit](evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4-scale.html), three saves
produced the same 5,420,812,642-byte fragmented MP4. Engine time:
114.16, 68.39 and 95.31 seconds (median input 54.24 MiB/s). These are
packet copies, not video encodes. The second and third saves followed
cancellation and a rejected write past 4 GiB. Both partial files were
discarded. Peak private memory above blank Chrome was 177.16 MiB
during the jobs. Between jobs Chrome's model service raised the full
tree to +348.95 MiB. The 250 MiB target includes all processes while
converting; a longer job can overlap that service and fail. Testing
used a headless browser directory adapter, not a manual native dialog.
See [the picker checks](evidence/2026-12-21T12-55-05-693Z-mkv-publication-ui.json) and
[release measurements](evidence/2026-12-21T12-57-38-565Z-mkv-to-mp4-avc-stress.json).

An earlier [private large-file test](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-scale.html) used the same
engine on a 5.42 GB synthetic H.264/AAC MKV. Three browser remuxes
produced identical MP4 files in 102–142 seconds of engine time.
Memory peaked at +168.844 MiB during conversion and +359.996 MiB
between saves. The test failed its automatic cleanup check; the
[later cleanup](evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4-cleanup.json) was verified separately.
These private tests alone did not establish the public limit.
In a [fresh browser](evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4-scale.html), cancellation and a
rejected write after 4 GiB each left no partial file. Both subsequent
saves matched the decoded MP4 exactly. Automatic cleanup passed.
The [10.055 GB attempt](evidence/2026-12-21T12-36-57-240Z-mkv-avc-mp4-scale.html) exceeded the
memory limit while writing. Chrome's on-device model process reached
270.66 MiB by itself. The complete browser peaked at +416.51 MiB
through cancellation. The partial output was discarded.

**H.264 MKV → MOV and 3GP.** These two routes load the separate
`mkv-iso` engine lazily. They need WebAssembly JSPI, SIMD and BYOB
streams. A single worker reads up to 256 KiB at a time and awaits each
write of at most 256 KiB. The unshared Wasm heap is fixed at 32 MiB.
The engine copies packets without re-encoding. It preserves known
video timestamps and reconstructs missing startup decode times only
from a verified, bounded prefix. AAC startup trim goes into the track
edit list. Players must honor edits for sync. In the conversion plan,
each AAC row shows its own source language, sample rate and startup
skip when the MKV header supplies those details. Even equal sample
counts can represent different delays: 1,024 samples are 21.333 ms at
48 kHz but 23.220 ms at 44.1 kHz. MOV remains selectable when
the new H.264 MP4 route is the initial suggestion.
Subtitles, attachments, chapters, some track flags and custom metadata
may not transfer. MPEG-TS still drops declared trim and is not suggested
when it would do so. The HEVC restriction remains separate.

[Six production saves and recovery](evidence/2026-12-20T20-36-46-944Z-mkv-iso-aac-summary.html)
used the same 163,327,853-byte H.264/stereo AAC fixture. This is the
tested input size for both formats, not a multi-gigabyte claim. See
also the [earlier writer's timing failure](evidence/2026-12-20T18-53-19-022Z-mkv-iso-aac.json).

The OpenDML AVI packet-copy engine can produce genuine MPEG-4 Part 2/MP3 and
MPEG-2/MP3 output from Matroska, but `mkv-to-avi` is currently hidden. Chrome
153 direct saves exceeded the 250 MiB complete-browser limit on both the
191.7 MB MPEG-4 source and the 215.3 MB published-maximum MPEG-2 source.
Bounded staging, 256/128/64 KiB final-copy windows, a 16 MiB stage-handle
reopen window, and one-worker asynchronous direct writing all had failing cold
sessions. Their outputs remained genuine and byte-exact; memory is the blocker.
See `evidence/mkv-to-avi-current-chrome-regression-2026-09-23.json`.

On Chrome 153, the public MPEG-TS-to-AVI direct-save route now writes its
random-access OpenDML AVI to quota-preflighted browser-private storage, then
copies it to the selected destination through one backpressured 256 KiB buffer
and removes the stage. The prior two-worker direct writer made the same
198,421,306-byte AVI but took about 48 seconds and peaked at 294.0 MiB. Nine
staged direct runs on the identical 199,649,420-byte source took 4.336-4.907
seconds at 248.3 MiB worst complete-browser incremental private memory. Exact
MPEG-4/MP3 packets, full decode, 24 OpenDML segments, midpoint seek, output
hash, cancellation, write failure, and worker-crash cleanup passed. Only 1.7
MiB of direct-save headroom remained on this machine; staging temporarily uses
one output-sized amount of private disk. See
`evidence/mpeg-ts-to-avi-current-chrome-optimization-2026-09-23.json`.

The public MOV-to-AVI route now uses the same bounded staging topology for
direct saves. On Chrome 153, the unchanged writer failed all three 250 MiB
complete-browser memory runs and took 46.797–48.737 seconds; nine staged runs
on the identical 191,718,419-byte source took 4.052–4.723 seconds, with a
244.191 MiB worst observed peak. All accepted outputs were the same genuine
198,392,670-byte indexed OpenDML AVI, with exact MPEG-4/MP3 packets, full
decode, midpoint seek, and cancellation, write-failure, and crash cleanup.
Staging temporarily uses output-sized browser-private disk, then deletes it.
The 5.809 MiB observed memory margin is not a cross-machine guarantee. See
`evidence/mov-to-avi-current-chrome-optimization-2026-09-23.json`.

The public 3GP-to-AVI route also needed current-Chrome recovery: its unchanged
direct writer reached 276.406 MiB in one of three runs. Nine staged direct
saves of the same 177,146,977-byte video-only source passed in 2.991–3.644
seconds, at 244.980 MiB worst, producing the exact same 183,376,276-byte
genuine indexed AVI. Packet hashes, full decode, midpoint seek, cancellation,
write-failure, and worker-crash cleanup passed. The nine-run median was 6.26x
faster; private staging temporarily uses output-sized disk and its measured
5.020 MiB memory margin is not a cross-machine guarantee. See
`evidence/3gp-to-avi-current-chrome-optimization-2026-09-23.json`.

MP4 → IVF extracts video without re-encoding. The first video track must
be [VP9](evidence/2026-12-21T15-16-51-434Z-mp4-to-ivf-stress.html) (up to 170,007,911 input bytes)
or [AV1](evidence/2026-12-21T15-24-15-224Z-mp4-to-ivf-stress.html) (up to 148,917,852 input bytes).
The picker checks each file; the worker checks again before writing.
VP9 packets are unchanged; AV1 gains temporal delimiters. IVF uses a
fixed frame rate, so variable timing may change. It cannot carry the
audio, other tracks, chapters, rotation or container metadata.

MKV/WebM-to-IVF copies the first AV1, VP8, or VP9 compressed video stream into
a genuine fixed-rate IVF file and explicitly excludes everything IVF cannot
represent. Its 128 MiB three-run browser gate completed each 162.5 MiB source
in 0.861-0.924 seconds (175.9-188.9 MiB/s), used fixed 32 MiB Wasm, and peaked
at 218.5 MiB complete-Chromium incremental private memory. Exact results are in
`evidence/ivf-extraction-browser-2026-09-09.json`.

IVF-to-WebM and IVF-to-Matroska packet-copy the contained AV1, VP8, or VP9
video without decoding or re-encoding. The accepted reusable 256 KiB BYOB input
path and bounded 1 MiB direct writes converted the 169,519,329-byte VP9 source
in 0.728-1.209 seconds after warm-up/direct setup while staying below the 250
MiB complete-Chromium memory limit. AV1 and VP9 outputs passed complete decode,
repeatable hash, cancellation, and cleanup checks. Exact results and the
byte-for-byte no-Docker publication run are recorded in
`evidence/ivf-input-browser-2026-09-11.json`.

AVI-to-3GP is public again after a Chrome 153 re-audit. Compatible video is
packet-copied into a genuine `3gp4` container; incompatible AVI MP3 audio is
explicitly excluded. The old direct writers exceeded the unchanged 250 MiB
complete-browser limit. Direct saves now use quota-preflighted browser-private
staging, then copy the completed output to the selected destination through a
single bounded 256 KiB buffer and remove the temporary file. Nine direct-save
runs on a 159,500,442-byte AVI finished in 2.032-2.882 seconds at 244.0 MiB
worst memory; three OPFS runs finished in 0.910-1.230 seconds at 233.4 MiB.
All produced the same fully decoded 157,854,896-byte 3GP. Cancellation during
the final copy, write failure, and worker-crash cleanup passed. The direct-save
margin is 6.0 MiB on the tested machine, not a cross-machine guarantee. See
`evidence/avi-to-3gp-staged-current-chrome-2026-09-23.json` and the rejected
candidate record `evidence/avi-to-3gp-current-chrome-2026-09-21.json`.

AVI-to-MOV uses the same fastest lossless packet-copy path for certified H.264
or MPEG-4 Part 2 video, retains compatible AAC, and explicitly excludes
incompatible AVI audio such as MP3. A 159,500,442-byte MPEG-4/MP3 source
produced the same genuine 157,854,929-byte QuickTime MOV in all six measured
browser runs. OPFS completed in 0.854-1.105 seconds at 192.2 MiB worst
incremental memory; direct-save completed in 1.797-2.134 seconds at 211.8 MiB.
Full decode/hash, repeatability, bounded I/O, cancellation, write-failure, and
cleanup gates passed. Exact results are in
`evidence/avi-to-mov-browser-2026-09-11.json`. Hosted no-Docker run
[34633039664](https://github.com/tanishqbaweja/fileconverter/actions/runs/34633039664)
then rebuilt the pushed remux module byte-for-byte in 7m44s, passed hosted
cleanup, skipped mismatch upload, and retained zero artifacts.

AVI-to-MPEG-TS packet-copies certified H.264 or MPEG-4 Part 2 video plus AAC or
MP3 audio, preserving both compressed streams without re-encoding. A
159,500,442-byte MPEG-4/MP3 source produced the same genuine 163,700,248-byte
transport stream in all six accepted browser runs. OPFS completed in
1.097-1.336 seconds at 189.5 MiB worst incremental memory; direct-save completed
in 6.266-6.583 seconds at 245.3 MiB. Exact video/audio packet hashes, full
decoded-video equality, cancellation, forced-write cleanup, bounded I/O, and
repeatability passed. The direct path yields one event-loop task per 8 MiB so a
cancel request cannot be starved by synchronous writes, with no measured
slowdown outside the prior 5.997-6.829 second baseline range. Exact results are
in `evidence/avi-to-mpegts-browser-2026-09-12.json`. Hosted no-Docker run
[34669858579](https://github.com/tanishqbaweja/fileconverter/actions/runs/34669858579)
rebuilt pushed commit `8c74fa5` byte-for-byte in 7m24s, passed cleanup, skipped
mismatch upload, and retained zero artifacts.

On Chrome 153, AVI-to-MPEG-TS direct saves now stage output in quota-preflighted
browser-private storage and copy it to the chosen destination through one
backpressured 256 KiB buffer; the stage is deleted on success, cancellation, or
failure. The former two-worker direct writer exceeded the 250 MiB memory cap
(275.352 MiB worst), and a one-worker direct writer still reached 250.273 MiB.
The staged path produced the identical genuine 163,700,248-byte MPEG-TS in nine
direct runs across three cold sessions in 2.463-3.445 seconds at 247.625 MiB
worst complete-Chromium incremental private memory. Three OPFS runs passed in
1.244-1.613 seconds at 214.152 MiB worst. Packet identity, full decode,
bounded I/O, cancellation, injected write failure, worker-crash cleanup, and
repeatability passed. The direct-save headroom is only 2.375 MiB on this
machine and Chrome version; staging temporarily requires output-sized private
disk space. See `evidence/avi-to-mpegts-current-chrome-optimization-2026-09-23.json`.

AVI-to-FLV packet-copies certified H.264 video and MP3 audio without decoding or
re-encoding. A 145,328,774-byte, 60-second AVI produced genuine 143,904,205-byte
FLV outputs in six accepted Chrome runs. OPFS completed in 1.302-1.989 seconds
at 189.5 MiB worst incremental memory; direct-save completed in 5.694-6.318
seconds at 222.4 MiB. The generic two-worker direct writer was rejected at
256.96 MiB; this route instead uses the browser's asynchronous random-access
file stream, removing one worker while retaining FLV trailer seeks, one pending
operation, cancellation, exact compressed packets, and full decoded-video
equality. The selective stress generator creates only the required source in
about 2.1 seconds, and cleanup removes the source and every converted copy.
Exact results are in `evidence/avi-to-flv-browser-2026-09-12.json`.
Hosted no-Docker run
[34684202707](https://github.com/tanishqbaweja/fileconverter/actions/runs/34684202707)
rebuilt all six FFmpeg Wasm variants byte-for-byte from pushed commit `3230248`
in 12m24s, skipped mismatch upload, and passed repository-local cleanup. Both
obsolete candidate artifacts were deleted, leaving zero artifacts on all three
AVI-to-FLV build runs.

MP4-to-AVI direct saving was re-audited on Chrome 153 after the unchanged
generic random-access writer regressed to 46.2-46.4 seconds and 300.2 MiB. The
route now performs its seek-heavy OpenDML mux in quota-preflighted app-owned
private storage, then copies to the selected destination with one reusable 256
KiB buffer and one pending write before deleting the temporary file. The final
191,718,445-byte fixture passed three direct runs in 3.976-4.268 seconds at
246.566 MiB worst complete-Chromium incremental private memory, producing the
same genuine 198,392,670-byte AVI and SHA-256 as the baseline. Exact compressed
packets, full native decode, 24 indexed OpenDML segments, repeatability,
final-copy cancellation/failure cleanup, and zero retained scratch bytes all
passed. A forced worker crash also removed both the private staging entry and
the partial directory destination before the replacement worker became ready.
This is an 11.10x median speedup without changing fidelity, privacy, or
the 250 MiB limit. Exact accepted and rejected trials are in
`evidence/mp4-to-avi-current-chrome-optimization-2026-09-21.json`.

Historical result only (withdrawn for timing errors): on Chrome 153, the
route-specialized 1,197,888-byte Wasm core performed only Matroska demux and MP4
mux work, with no decoders or encoders. It wrote the seekable mux to
quota-preflighted app-owned private storage, copied it to the selected
destination through one reusable 512 KiB buffer with one pending write, and
deleted the staged file on success, failure, cancellation, or worker
replacement. The protected 2,958,573,265-byte source passed three repeatable
runs in 39.302-48.801 seconds at 207.094 MiB worst complete-Chromium incremental
private memory. A separate 25.579-second strict run passed at 238.023 MiB and
proved that all 296,160 HEVC and 289,221 AAC packets exactly match the source.
The output was a genuine 2,962,151,522-byte MP4, but packet equality did
not prove correct presentation times.
The faster-looking 1 MiB final-copy candidate was rejected at 257.121 MiB; the
768 KiB candidate was slower than 512 KiB. Exact accepted and rejected trials
are in `evidence/mkv-to-mp4-current-chrome-optimization-2026-09-21.json`.
Pushed commit `c3a525a` passed the exact no-Docker `within-direct` rebuild in
[run 35809382089](https://github.com/tanishqbaweja/fileconverter/actions/runs/35809382089)
with no retained build artifact.

Lossless **HEVC** MKV → MP4 is **not supported by the current builds**. It is absent
from both the public selector and the catalogue. The original muxer changes
timing. The corrected staged version exceeded 250 MiB on the third full
original (405.113 MiB). The corrected direct writer passed three original
files in one session and one in a fresh session (213.074 MiB worst), and
individual 5.35 and 9.51 GB files. It failed the 5.35 GB repeat test with
the production assets served normally: Chrome reached 343.395 MiB on job
two; Edge and Brave exceeded 300 MiB on job one. A Chrome background
service contributed to the peak. No browser services are discounted.
The [repeat traces](evidence/2026-12-11-mkv-repeat-change-headroom.json)
rule out a Wasm-only fix. These implementations are rejected for release;
this is not a claim that the format pair is inherently impossible.
See the [original withdrawal](evidence/2026-11-16-mkv-publication-hold.json).

The [24 MiB parser-only specialist](evidence/2026-12-21T13-52-20-176Z-mkv-hevc-mp4-original.json)
copied the 2,958,573,265-byte original to a 2,962,295,958-byte MP4 in
36.85 seconds. It repackaged the existing HEVC and AAC streams. Independent
validation decoded all 296,160 video frames and matched the 5.1 audio,
including its 5,058-sample trim. Titles became MP4 track names. The custom
website tag, subtitle and cover were excluded. In the [same-tab test](evidence/2026-12-21T14-09-13-706Z-mkv-hevc-mp4-repeats.json),
the first two saves matched that output; the third was cancelled. Chrome’s
model service alone reached 286.05 MiB at the +401.51 MiB full-tree peak.
The 250 MiB requirement applies even when the cause is outside the converter.

The [single-worker packed alternative](evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats-comparison.html)
keeps the same private 24 MiB engine. A 256 KiB AVIO callback appends
to the worker's only 1 MiB destination slot. A seek, full or nearly full
slot, flush or end of stream sends the occupied prefix to the actual file.
One write may be pending. Its bytes cannot be reused until acknowledgement;
cancellation discards any unsent tail. There were 2,908 writes per full
save instead of 13,431. Five full saves in two Chrome sessions matched
the decoded reference by SHA-256. Median worker time was 17.53 s
(16.37–51.38 s), peak +175.37 MiB. Both cancellation and write-failure
recovery passed. Neither session reproduced the previous model-service
spike. This is not a general speed guarantee or approval for larger files.
The HEVC writer is private; public H.264 uses its separate 256 KiB slot.

At [5.35 GB](evidence/2026-12-21T14-46-03-363Z-mkv-hevc-mp4-packed-5gb-series-summary.html) the packed HEVC writer
completed two byte-identical MP4s in 35.64 and 42.86 seconds. The first
was independently decoded. Both MP4 seek indexes point beyond 4 GiB.
An intentional cancellation after 4.32 GB cleaned up, but the next save
exceeded the memory limit. Its +292.22 MiB peak included 164.04 MiB
from Chrome's model service. The later +370.95 MiB session peak occurred
outside conversion. No new HEVC route or higher limit was released.

The [selected-file test](evidence/2026-12-21T18-10-44-356Z-mp4-hevc-picked-original-summary.html) used the normal
destination controls with a headless OS dialog adapter instead of the test
directory. The single worker was retired after each terminal result and
started on demand for a new save. The full original produced a byte-identical
2,962,295,958 B MP4 in 18.096 s at +188.578 MiB. On the [same 5.35 GB
input](evidence/2026-12-21T18-13-21-519Z-mp4-hevc-picked-5gb-summary.html), one full save and a cancellation
past 4 GiB passed. Recovery still exceeded the 250 MiB limit: +304.813 MiB
through abort, including 134.355 MiB in Chrome’s model service. Output and
worker counts returned to zero after every job. The two remaining jobs
were not run. The setup was private and did not exercise a native dialog.
Replay both results without media: `node scripts/report-hevc-picked-file.mjs --check`.

A [private pipelined direct writer](evidence/2026-12-20T13-35-24-978Z-mkv-pipeline-original-repeats.html)
overlaps packet processing with a single pending 1 MiB write. Four complete
2.96 GB saves matched the independently decoded MP4 and peaked at or below
240.113 MiB. The cold session retained 130.410 MiB above idle after cleanup
(96 MiB maximum), so this version is also withheld. The 11.974–15.107 s
times are for remuxing, not video encoding or a measured relative speedup.

A separate [private audio conversion experiment](TESTED.md) copies H.264
or HEVC video from MKV or MP4 and changes one AAC track to 16-bit FLAC
in streaming Matroska. Three small fixtures and two post-interruption
saves passed independent checks. It does not restore information lost to
AAC. Output may be larger and lacks a seek index and container duration.
The [full-length test](evidence/2026-12-20T18-30-18-460Z-video-flac-original-summary.html)
stopped at 380.3 MiB over blank. The largest new Chrome child alone
used 271.3 MiB; its role could not be confirmed. The incomplete file was
removed. This option is not available in the public selector.

With the [updated progress display](evidence/2026-12-20T13-54-28-211Z-mkv-pipeline-original-repeats.html),
the private writer passed three full-original jobs on the same page plus
one fresh headless Chrome session. The four verified saves took 12.361–38.630 s;
peak incremental private memory was 203.117 MiB at most and post-job cleanup
at most 52.703 MiB above idle. This establishes the original-file result only.
It does not attribute the change to CSS alone or establish a speedup.

The [same build at 5.35 GB](evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
also passed three same-page runs and a fresh session, with peaks of
137.543–200.441 MiB and cleanup of 18.254–60.133 MiB above loaded idle.
Each 5,350,648,699-byte MP4 matched the independently decoded reference.
These results do not establish support for arbitrary MKVs.

The [three-size comparison](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-comparison.html)
explains why lossless HEVC MKV → MP4 stays private. The first 9.51 GB remux
passed at 203.344 MiB in 102.810 s. During job two, Chrome's on-device
model service accounted for 265.184 MiB at a **382.535 MiB** whole-tree
increase. The browser job was cancelled. The [session records](evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-sessions.json)
also show a separate 347.004 MiB increase *between* the second and third
5.35 GB saves. [Matching the process IDs and creation times](evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child-comparison.html)
identified the model service in that spike too. Chrome 159 reached
258.301 MiB over baseline even on a blank page with no converter.
Neither the service nor its memory is excluded. The separate HEVC → MOV
repeat had an unidentified child; its role is still unknown.

### Save a subtitle track from an MKV

Select one MKV, choose **SubRip (SRT)**, select the track by number
and language, and choose a destination file. Only that track is saved.
Video, audio, attachments, other tracks, chapters, language metadata and
default/forced flags stay in the original. This is a separate subtitle
file, not a way to put subtitles or sound in the MP4 output.

The input limit is 2,958,573,265 bytes. This route requires a single
Matroska segment with finite clusters and a UTF-8 SubRip track visible
in the bounded header scan. It preserves cue text, inline markup and
line breaks. Numbers are regenerated; times round to milliseconds.
Each cue needs a duration or track default. Compressed, encrypted, laced
or transformed subtitles, ambiguous or blank cue lines, payloads above
16 KiB, timestamps of 100 hours or longer, over a million cues or over
eight million elements are rejected. Up to 4 KiB of verified trailing
zero fill is ignored with a warning. Fonts and player rendering may differ.

The worker scans the source once in 8 MiB windows with a reusable
256 KiB byte buffer, a 32 KiB output slot and one outstanding write.
It does not decode or copy video to temporary storage. A pending
read is interruptible and times out after about 15 seconds without data.
The [full-source checks](evidence/2026-12-20T17-40-34-029Z-mkv-to-srt-stress.html)
matched all 2,590 cues and six files, with a worst peak of 164.039 MiB.
The [normal selector](evidence/2026-12-20T17-52-09-651Z-mkv-subrip-picker.json) saved
the same 186,087 bytes at 183.801 MiB. These were headless Chrome tests
with local destination adapters, not manual OS-picker tests.

### Video and audio choices

For a single MKV, the public selector waits for stream inspection. It can
suggest a published container copy only if every detected video and audio
track can be copied and the input is within the recorded test size. If no
such suggestion is available, choose the destination explicitly and review
the exclusions. The public MPEG-4 Part 2 MP4 re-encodes the first video
stream **without audio**. M4A extracts AAC **without video**. Neither is
a lossless substitute for MKV → MP4. The [selector check](evidence/2026-12-20T15-36-38-482Z-mkv-publication-ui.json)
verifies these disclosures against the full original.

The [private MPEG-4 + AAC experiment](evidence/2026-12-20T15-32-21-017Z-mkv-mpeg4-aac.json)
uses the production worker with a separately compiled CPU-only engine.
The worker decodes H.264 or HEVC and encodes MPEG-4 Part 2; FFmpeg
interleaves the original AAC packets with the encoded video in fragmented
MP4. Its fixed Wasm memory was reduced from 96 to 64 MiB. One 256 KiB input buffer is
reused through seeks, with one outstanding destination operation. This
requires JSPI and is restricted to localhost, a test directory and a
separately staged static package. It cannot select the public engine as
a fallback. The initial files passed timing and audio validation but
exceeded the 2 Mbit/s video target. Correcting the time units restored
rate control but the 720p HEVC fixture fell below the fixed picture
quality threshold. [Eight encoder settings](evidence/2026-12-20T16-10-47-963Z-mkv-mpeg4-aac-bframesrd-comparison.html)
were tested. Only the last met both targets on both fixtures. The
[single-worker version](evidence/2026-12-20T16-30-39-731Z-mkv-mpeg4-aac-bframesrd.json)
matched both validated files and [recovered from cancellation and write failure](evidence/2026-12-20T16-32-09-268Z-mkv-mpeg4-aac-recovery-bframesrd.json).
The [subsequent full-source attempt](evidence/2026-12-20T16-43-03-385Z-mkv-mpeg4-original-summary.html)
exceeded the 250 MiB limit. Chrome's full tree peaked at 365.922 MiB
above blank. A new process accounted for 236.758 MiB; its role is
unknown. The browser cancelled and the partial file was removed.
There is no completed full-movie output or quality result for this
engine. It is not a public profile.

MKV → MOV is restricted to H.264 video and AAC audio. On the full original
the HEVC writer produced a real 2,962,151,451-byte QuickTime file, but shifted
the video start from 0 to 83 ms, omitted the 5,058-sample AAC trim and changed
the forced disposition. The picker and per-file worker now block this case.
See the [MOV validation and memory results](evidence/2026-12-20-mkv-original-mov.html).

The separate **private HEVC MOV** engine loads only Matroska demux,
HEVC and AAC parsers and the QuickTime muxer. It uses the HEVC header
reorder depth and a bounded packet prefix to reconstruct missing startup
DTS. It carries AAC priming in the track edit list, preserves known
timestamps, and copies packets without decoding video. A 24 MiB fixed
unshared Wasm heap, 256 KiB input reads, one owned 1 MiB output slot and
one in-flight write replace the older path. Input reads can overlap the
write; flush, truncate and close must await it. Only the cancellation
word is shared. A failed write must not become a completed save.

The [first private pass](evidence/2026-12-20T19-41-05-706Z-mkv-hevc-mov.json)
fixed both clocks but failed the track flag check. The replacement
uses [QuickTime track user data](https://developer.apple.com/documentation/quicktime-file-format/track_atom/user-defined_data_atom)
and the existing [FFmpeg track kind writer](https://github.com/FFmpeg/FFmpeg/blob/n8.1.2/libavformat/movenc.c#L3992)
for role metadata. This is FFmpeg round-trip metadata, not a guarantee
that QuickTime players enforce the Matroska forced flag. Track titles
are stored as track names. The custom website field, encoder identity,
SubRip track and PNG attachment are not preserved.

The private writer is compiled separately (no published files
replaced). To reproduce it, use the non-container
[CPU recipe](.github/workflows/mkv-iso-clock.yml), which pins the SDK
checkout, compiler version, FFmpeg tarball, parser changes, linker
arguments and Wasm memory bounds. `scripts/build-mkv-iso-clock.mjs --hevc-mov`
generates the HEVC-only package in CI-owned scratch. The Windows check
verifies every downloaded binary against the recorded build and serves
them from a separate, short-lived production build copy under `work`.
A headless directory picker adapter supplies a real browser file handle
in the test profile; no manual/external-drive picker coverage is implied.

The original is never copied or truncated. For the first completed MOV
of a new build, FFprobe compares the complete packet streams, codec
configuration, disposition flags, language and duration. FFmpeg checks
decoded audio against the known source PCM digest and independently
decodes the full video to a null sink. It never creates the MOV. A new
repeat may reuse that decode only on complete file hash and length
identity, an unchanged engine, the original source and an independently
checked serialized edit list. Memory, cleanup and privacy are checked
separately on every job.

The [corrected full save](evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov-summary.html) passed
independent verification, including every frame and decoded audio.
[Recovery passed, but repeated saves did not](evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats-summary.html):
the third same-session job reached 329.309 MiB over blank and was
cancelled. The full HEVC MOV writer remains private.

### Optional CPU-only Colab verification

The [fixture generator](scripts/colab-mkv-fixture.py) runs in a fresh CPU
runtime. It fetches the public synthetic seed, source-builds a minimal native
FFmpeg at the Windows generator revision, checks both the seed and a short
determinism probe, then generates, hashes and removes the 5.35 GB MKV. The
[recorded SHA-256](evidence/2026-12-20-colab-mkv-source.json) matches the
Windows input. This prepares test data only. It does not convert any user
file or validate a browser's memory.

For an independent functional check, run
`colab run --timeout 1800 scripts/colab-browser.py <public-commit-sha> <job>`.
Each job checks out the pinned public project on a fresh Linux CPU VM.
Jobs: 1 planner, 2 privacy/offline, 3 static hosting and SVG publication,
4–9 remux, 10–11 audio metadata, 12–15 streaming, 16–17 images, 18 media
options. Use only authorized paid capacity within provider limits. The
separate [batch launcher](scripts/run-colab-browser-jobs.mjs) is opt-in,
requires exactly 18 funded profiles, never switches an assignment or
retries on quota failure and does not request accelerators. The independent
jobs share no files. No personal MKV, local checkout, Drive mount, tokens
or API keys are passed to the runtimes. Only synthetic fixtures and code
from the public revision are used. Check the result **and** session cleanup
for every job. These are not Windows process-tree or manual picker tests.

Known timing limitation: on a verified HEVC/AAC Matroska fixture, the withdrawn
staged MKV-to-MP4 route copied every compressed packet but changed their
presentation timestamps. Video moved 83 ms later; audio packet offsets varied
from 21 to 83 ms. Corrected private builds failed repeat memory checks.
This is one measured fixture, not a finding about every
MKV or a measurement of audible desynchronization. See
`evidence/2026-11-08-mkv-staged-timeline-cause.json`.

Measured audio extraction also converts AAC in MP4, MOV, MPEG-TS, or FLV and
MP3 in AVI to Opus or Ogg Vorbis. Vorbis in OGV converts to Opus or MP3. These
lossy routes use the same fastest quality-certified encoders as standalone
audio, exclude video and unsupported container metadata explicitly, and remain
bounded by one direct destination operation.

OGV/Vorbis to AMR-NB is explicitly unsupported and absent from the selector:
its retained 137,218,662-byte quality run measured -3.58873 dB ASDR against the
unchanged -3 dB floor. The floor was not weakened to advertise the route.

The registry records the exact tested size and limitations for every individual
route; the UI exposes that same evidence. VP8 WebM and MPEG-4 Part 2 MP4 are
public after passing their three-run gates on the untouched
2,958,573,265-byte fixture. The app never substitutes an extension rename or a
server conversion. Separate VP9 WebM routes passed three-run gates on genuine
181,825,549-byte MKV, 147,136,625-byte MP4, 147,136,647-byte MOV,
137,635,308-byte OGV, and 136,166,136-byte M2V sources.

The compatible Theora/Vorbis Matroska-to-OGV route is a genuine bounded packet
copy, not an extension rename. Its exact packet, full-decode, cancellation,
write-failure, three-run memory, cleanup, and no-Docker build results are in
`evidence/compatible-ogv-copy-2026-09-07.json`.

AVI-to-OGV is a genuine decode-and-re-encode route, not an extension rename.
The isolated libtheora module uses the measured fastest speed level, bounded
quality/width/frame-rate controls, asynchronous 256 KiB input, single-flight
output, and explicitly excludes AVI audio. A deterministic 143,180,538-byte AVI
passed three OPFS and three direct-save Chrome runs at 220.9 MiB and 231.7 MiB
worst incremental private memory, respectively. Exact output, full decode,
visual quality, cancellation, write failure, and cleanup evidence is recorded in
`evidence/avi-to-ogv-browser-2026-09-13.json`.

Raw MPEG-2-to-OGV also performs genuine decode and Theora re-encode. A
136,166,136-byte, 496-second elementary stream produced an independently
decoded 86,555,131-byte OGV with all 11,904 frames in three same-session
Chrome runs per destination mode. Worst complete-Chrome incremental private
memory was 247.789 MiB in OPFS mode and 246.250 MiB for selected-destination
saves, against the unchanged 250 MiB ceiling. A separate maximum-quality
selected-destination run produced 118,761,511 bytes at 239.625 MiB; it was
not represented as a repeated three-run gate. Selected-destination saves use
quota-preflighted browser-private staging followed by one backpressured
256 KiB copy, then delete the stage. The 2.211 MiB worst observed headroom
is narrow and is not a cross-machine promise. Historical failed direct memory
and OPFS harness results remain in
`evidence/m2v-to-ogv-candidate-2026-09-25.json` and the accepted measurements
in `evidence/m2v-to-ogv-staged-save-2026-09-25.json`.

The living [tested conversion ledger](TESTED.md) lists every public passed
profile, retained Chrome stress evidence, exact I/O bounds, cleanup status, and
explicit remaining gaps. Regenerate it after profiling with
`npm run tested:ledger`.

Before enabling a selected route, the app functionally validates the browser
features that route requires. It validates core and SIMD WebAssembly modules,
round-trips GZIP, zlib DEFLATE, and raw DEFLATE streams, opens OPFS, measures browser storage,
digests data with Web Crypto, checks the selected image MIME type with
ImageDecoder, creates an OffscreenCanvas context, exercises
SharedArrayBuffer/Atomics, and queries concrete WebCodecs encoder
configurations. Every requirement string in the registry has an exact
fail-closed mapping. Missing features are listed in the converter and disable
the start action; the app never falls back to uploading or full-file buffering.
File and directory picker API availability is checked before interaction, while
real handle permissions, writes, failures, cancellation, and cleanup are tested
after the required user gesture.

WebCodecs media acceleration is capability-probed but is not currently selected
by a public media route. The measured Chrome 152 audit found functional and fast
VP8, hardware-preferred VP9, Opus, and AAC codec primitives, but WebCodecs emits
elementary codec chunks rather than a complete converted file. The primitive
benchmark excludes demuxing, decoding and frame transfer, timestamp/stream
coordination, container muxing, metadata, direct disk I/O, validation, and
complete-process memory measurement, so its sub-second timings are not claimed
as file-conversion performance. The existing bounded FFmpeg Wasm routes remain
the controlled-memory fallback and sole certified production media path. The
decision, exact three-run results, capability matrix, and conditions for a fair
end-to-end A/B are recorded in
`evidence/webcodecs-acceleration-audit-2026-09-07.json`.

## Bounded-memory architecture

Long-run test measurement uses a bounded, lossless disk journal; the diagnostic
RAM tail is not the peak source. See [native memory journals](docs/native-memory-journals.md)
for limits, streamed replay, cleanup and the distinction from conversion acceptance.

```text
Browser File
  -> bounded worker slice/BYOB reader (<= 256 KiB)
  -> dedicated conversion worker
  -> custom FFmpeg AVIOContext / streaming transform
  -> one positional write in flight (normally <= 256 KiB)
  -> user-selected destination

Historical staged MKV-to-MP4 path (not public):
  -> route-specialized mux writes <= 1 MiB chunks to a seekable private stage
  -> one reusable 512 KiB buffer copies to the selected destination
  -> the private stage is deleted on every terminal path
```

Media conversion uses FFmpeg libraries directly through
`media/ffmpeg/within_remux.c`; it does not run the FFmpeg CLI and does not use
MEMFS for large input or output.

For sequential reads, a persistent BYOB byte-stream buffer is reused. Direct
AAC, Ogg Vorbis, and Ogg Opus extraction always uses this reusable path so a
large source never creates a second source-sized synchronous Blob allocation. A genuine
FFmpeg seek cancels that reader and opens a new bounded stream at the requested
offset. Bytes are copied once from the browser-owned BYOB view into FFmpeg's
256 KiB AVIO input buffer. FFmpeg's ordinary output callbacks expose at most
256 KiB. The withdrawn MKV-to-MP4 route uses a separately bounded 1 MiB specialist
to reduce browser/Wasm crossings while muxing to synchronous origin-private
storage. After muxing, one reusable 512 KiB buffer copies the staged file to the
selected destination with strict one-write backpressure, then deletes the
stage. Other direct media routes use a dedicated destination worker that owns the user-selected
`FileSystemWritableFileStream` and its writer for the full job. The conversion
worker copies one chunk into a profile-bounded `SharedArrayBuffer`, waits with Atomics,
and cannot queue another operation until the destination worker acknowledges
the write. Random offsets, truncate, close, abort, and a bounded 4 KiB error
message use the same one-command bridge. Browsers without that isolated-worker
capability retain the awaited asynchronous stream fallback.

Audio muxers often expose only 2-24 KiB at a time even though the destination
accepts a larger bounded write. The direct-save media bridge therefore copies
adjacent M4A, WAV, FLAC, AIFF, and AMR packets into one reusable 256 KiB coalescing buffer.
It flushes before a non-contiguous write, truncate, close, or explicit flush;
the destination still permits only one operation and at most 256 KiB in flight.
This changes only write granularity, not decoding, encoding, samples, metadata,
or output bytes.

Raw BZIP2 and TAR.BZ2 use a separate lazy-loaded libbzip2 1.0.8 Wasm module.
It reuses a 256 KiB browser read buffer, copies that bounded view into a fixed
8 MiB Wasm heap, drains owned 64 KiB output chunks, and awaits the one active
destination write before continuing. Compression uses the standard lossless
level-1 100 KiB block for lower memory and faster browser throughput; no full
source, output, or TAR tree is materialized.

Raw XZ and TAR.XZ use a separate lazy-loaded XZ Utils 5.8.3 liblzma Wasm
module. It uses the same 256 KiB reads, owned 64 KiB output chunks, one awaited
write, and streaming TAR validation with a fixed 48 MiB Wasm heap. Compression
uses standard lossless preset 0 and CRC64 for the fastest low-memory XZ route;
the decoder is additionally capped at 32 MiB of liblzma allocations.

The automated large-file harness uses synchronous OPFS access so it can profile
and independently validate an output without creating another multi-gigabyte
copy. That path rotates the access handle every 128 MiB and flushes every 8 MiB.
It is test/fallback storage, not the normal production destination.

A separate real-Chrome test remuxes H.264/AAC Matroska through the production
private stage and selected `FileSystemFileHandle` destination, streams the
result to a project-local verifier in 64 KiB chunks, probes and fully traverses
it with native FFmpeg, and deletes both test-owned copies. It asserts one
pending operation, 262,144-byte input reads, at most 1,048,576-byte mux writes,
and a 524,288-byte reusable final-copy buffer.

Hard limits:

- AVIO input buffer: 262,144 bytes
- AVIO output buffer: 262,144 bytes including H.264 MKV -> MP4; 1,048,576 bytes for historical staged MKV -> MP4
- maximum browser read chunk: 262,144 bytes
- maximum browser write and queued output: 262,144 bytes including H.264 MKV -> MP4; historical staged MKV -> MP4 mux stage 1,048,576 bytes and selected-destination copy 524,288 bytes
- direct audio packet-coalescing buffer: 262,144 bytes
- BZIP2 input/output buffers: 262,144 / 65,536 bytes; fixed Wasm memory: 8 MiB
- XZ input/output buffers: 262,144 / 65,536 bytes; fixed Wasm memory: 48 MiB;
  decoder allocation limit: 32 MiB
- outstanding output operations: 1
- direct-writer shared command, payload, and error storage: up to 1,052,704 bytes on shared-writer routes; staged MKV -> MP4 does not create that writer worker
- active workers during direct media output: normally 2; H.264 MKV -> MP4 and historical staged MKV -> MP4 each use 1
- initial Wasm memory: 32 MiB normally; historical staged MKV -> MP4 starts at 24 MiB
- maximum Wasm memory: 96 MiB normally; historical staged MKV -> MP4 is capped at 64 MiB; the released H.264 MP4 writer is fixed at 32 MiB
- shared Wasm memory: 96 MiB hard maximum; 32 MiB observed for lean media
  routes including AV1 WebM copy, 80 MiB for VP8 WebM, and 88 MiB for VP9 WebM
- completed large input/output in MEMFS: prohibited
- text line, record, or subtitle cue: 1 MiB
- XML markup token: 256 KiB; nesting: 256 elements; attributes: 4,096 per element
- DOCX package metadata part: 1 MiB; main XML token: 256 KiB; package expansion: 100:1
- EPUB package metadata part: 2 MiB; spine items: 10,000; package expansion: 100:1
- XLSX metadata part: 2 MiB; shared-string XML: 64 MiB; shared strings:
  262,144 items, 8 MiB total characters, and 1 MiB per cell; worksheets:
  1,048,576 rows by 16,384 columns; package expansion: 100:1
- PPTX metadata part: 2 MiB; declared slides: 10,000; XML token: 256 KiB;
  package expansion: 100:1
- OpenDocument manifest: 2 MiB; XML token: 256 KiB; nesting: 256 elements;
  package expansion: 100:1; ODS cells and rows: 1 MiB text, 16,384 columns,
  and 1,048,576 rows; ODP pages: 10,000
- structured-data columns: 4,096
- image input: 64 MiB; decoded surface: 8,388,608 pixels; edge: 8,192 px
- JPEG XL input: fixed 112 MiB Wasm heap; 102 MiB tracked decoder allocation;
  1 MiB retained input window; 16 MiB maximum output stripe or animation-frame
  surface; 1,000 animation frames; 64 GiB and 1,000:1 aggregate decoded limits
- JPEG XL output: fixed 56 MiB Wasm heap; 44 MiB tracked encoder allocation;
  16 MiB pixel-callback ceiling; 64 KiB output writes; one pending write; one
  reusable decoded animation-frame buffer; 1,000 frames, 128 MiB output, and the
  same 8,388,608-pixel, 64 GiB, and 1,000:1 aggregate limits
- AVIF output: fixed 80 MiB static or separately lazy-loaded 88 MiB animated
  Wasm heap; 256 KiB pixel strips; 64 KiB maximum output writes; one pending
  write; 786,432 pixels per frame; 1,000 frames; 128 MiB output; 64 GiB and
  1,000:1 aggregate decoded limits
- animated AVIF: fixed 40 MiB Wasm heap; 256 KiB reads; 64 KiB maximum
  engine write; 16 MiB maximum frame surface; 1,000 animation frames; 64 GiB
  and 1,000:1 aggregate decoded limits
- ICO output: one PNG-compressed image; 256 px maximum per edge
- archive entries: 10,000; total expanded bytes: 64 GiB; expansion ratio: 100:1
- ZIP central directory: 8 MiB; ZIP64, encryption, links, and special files:
  rejected

Supported audio and video source previews read bounded headers in a short-lived
dedicated worker. Selecting another file cancels the old preview; only the
inspection summary is returned to the page. The parser loads on demand and
does not change the conversion engine or its memory limits.

The conversion worker is terminated after completion, cancellation, or failure. A failed or
cancelled OPFS job truncates and removes its app-owned entry. Startup and manual
cleanup remove only known converter scratch files, never directories or
user-selected destination files. Tabs running this version coordinate with Web
Locks: cleanup defers while any tab is using converter temporary storage. Retry
from Storage management after the other tab finishes. Without Web Locks, jobs
still clean up their own files, but the cross-tab sweep is disabled. Reload any
older open converter tabs before using manual cleanup after an upgrade.
Each FFmpeg job gets a four-byte shared atomic cancellation flag. Cancel sets
it before posting the worker message, so native packet loops can stop even if
synchronous Wasm temporarily prevents the worker from reading that message.
The flag is included in shared-buffer diagnostics and released at job end.

When an idle page enters browser-managed navigation history, the coordinator
releases its idle worker and cached compiled code on `pagehide`. A cached-page
return creates a fresh worker on persisted `pageshow`; active conversions,
queued starts, and final destination copies are left intact. Back/forward caching
remains browser-controlled. The headless navigation evidence covers both cached
and fresh-document returns; it is not a substitute for conversion stress-memory
acceptance. See `evidence/2026-10-28-idle-worker-cycle.json`.

Browser tests exercise write rejection, quota exhaustion, revoked destination
permission, and an uncaught worker crash after a real bounded write. Fault
injection is accepted only by the localhost `?test=1` harness. Write, quota, and
permission failures run through both its synchronous `within-test-*` adapter and
an isolated asynchronous `FileSystemFileHandle`; the application never sends a
fault request for a user-selected handle. Each case verifies that the partial
test output is empty or removed, deletes its test-created entry, and, after a
crash, verifies that a fresh conversion worker becomes ready.
Direct-handle faults are raised inside the destination worker after the bounded
write, then cross the 4 KiB shared error channel so writer-thread DOMException
names and messages cannot be hidden by a secondary shared-buffer decode error.
Cancellation is also exercised through the direct-save worker after more than
1 MiB of output has been written. The test verifies that abort discards the
transaction, leaves a zero-byte test entry, releases the destination lock,
restarts the conversion worker, and explicitly deletes the entry.

Files with the same detected input format can be selected as a batch. The user
chooses one destination folder, existing names are never overwritten, and files
are converted strictly sequentially through the same bounded engine with one
write in flight. FFmpeg batches retire the codec worker between files as well
as at the end. A batch is capped at
256 files before format inspection or destination creation, bounding retained
`File` handles, output names, and result slots. Worker progress is throttled to
at most eight non-forced messages per second; phase text is capped at 256
characters, warning/error text at 2,048 characters, and the UI retains only the
latest eight warnings. The browser suite converts Unicode-named files in one
batch, rejects a 257-file batch before output, parses both valid outputs, checks
the queue limits, and deletes every test-owned copy. A source audit covers all
37 current worker modules and both message loops; its static tests reject new
cross-job mutable state, mutable module containers, binary response payloads,
missing terminal cleanup, or an unreviewed worker inventory change. See
`evidence/worker-lifecycle-bounds-2026-09-01.json` for the dated original inventory;
the current tests retain the explicit updated inventory.

Media batches check every header before opening a destination. A single
inspection worker receives one file handle at a time. A batch over 2,048
identified streams must be split. Review each file's actions in the conversion
plan. Changing the review selection cannot bypass an incompatible file.
Incomplete headers can block the batch; header checks cannot predict all
decode or disk errors. Earlier saves remain if a later conversion fails.

For MKV, an automatic batch suggestion requires one published copy route
covering every file and its tested size. The converter will not suggest
MPEG-TS when it detects AAC CodecDelay. Explicit MPEG-TS conversion copies
compressed AAC but cannot preserve that initial trim. [Two recorded examples](evidence/2026-12-20T14-44-21-891Z-media-batch.json)
retained identical video frames and AAC payloads but played 1,024 extra
audio samples at the start. They failed sample-exact playback verification.

The source-inspection panel reports the locally detected format and category,
browser-provided MIME type, exact byte count, batch count, and modification time.
Bounded parsers present available container, codec, duration, bitrate, audio,
video, subtitle, and metadata signals for the supported media families before a
conversion starts. A separate fixed-256-KiB UTF-8 inspector reports structural
facts for CSV, TSV, NDJSON, JSON, XML, TXT, Markdown, HTML, SRT, WebVTT,
ASS/SSA, and TTML: record/line/cue counts, delimited header width, top-level
JSON shape, XML/HTML root and DOCTYPE presence, or subtitle sections. Prefix
counts are explicitly lower bounds when the source is larger than the ceiling;
the panel never displays source text, and the worker still performs complete
streaming validity and safety checks during conversion. A fixed 1 MiB binary
header inspector reports dimensions, declared depth/color form, animation, and
bounded metadata signals for PNG/APNG, JPEG, GIF, WebP, AVIF, BMP, and ICO
without decoding pixels; the same ceiling reports classic-TIFF page-directory,
dimension, depth/color, compression, orientation, and bounded metadata facts;
SVG uses the bounded UTF-8 path. A ZIP package
inspector reads at most the 65,557-byte tail plus a 1 MiB central-directory
prefix for ZIP, DOCX, XLSX, PPTX, ODT, ODS, ODP, and EPUB. It reports bounded
entry/size/compression/encryption/path-safety facts plus document-, sheet-,
slide-, OpenDocument-, and publication-package markers without decompressing
payloads or displaying embedded names. JPEG XL uses a dedicated pinned libjxl
0.12.0 inspector with fixed 16 MiB Wasm memory, 64 KiB reads, a 128 KiB input
window, an 8 MiB decoder-allocation ceiling, a 4 MiB scan ceiling, and at most
1,000 displayed frame headers. It reports dimensions, depth/color/alpha,
orientation, intrinsic dimensions, animation timebase/loop/ticks, and exact or
lower-bound frame counts while skipping pixel output. Non-ZIP archive families
use bounded metadata-only preflight too: TAR reads at most 256 isolated
512-byte headers while skipping payloads, GZIP/BZIP2/XZ wrappers read at most
64 KiB plus an eight-byte GZIP trailer, and 7Z reads only its 32-byte start
header plus one next-header marker.

The expanded headed review in
`evidence/headed-category-expansion-2026-10-03.json` covers seven additional
office, animated-image, 7Z, audio, media and compression successes, normal-page
destination selection, and Chrome 154 write-failure/cancellation cleanup.
It also records the fix for previous-job warnings persisting after an output
format change. These representative UI checks supplement the independent
output and process-memory gates. The headed DOCX review and the exact inspected
scopes are recorded in
`evidence/headed-docx-inspection-2026-09-25.json`,
`evidence/structured-source-inspection-2026-09-26.json`, and
`evidence/image-source-inspection-2026-09-27.json`, and
`evidence/package-source-inspection-2026-09-27.json`; remaining scope is
tracked in `REMAINING_WORK.md`.
Selecting a media destination produces a source-aware plan
for every inspected stream: copy, re-encode, exclude, or reject. The plan uses
the fixed certified FFmpeg profile policy. When the same physical destination
has both a public copy profile and a public re-encode profile, compatible input
stays on lossless copy and an incompatible copy plan automatically switches to
the certified encoder only if that encoder supports the inspected codec. The UI
names the switch before conversion. If no tested fallback exists, the input is
explicitly rejected rather than renamed or silently sent to an uncertified
decoder. The Start action is disabled when the bounded scan proves a required
stream or codec is absent or incompatible, avoiding a guaranteed-to-fail engine
run. `evidence/automatic-media-routing-2026-09-07.json` records the exhaustive
current pairing inventory and a genuine Chrome fallback conversion. The
engine still validates the complete container during conversion and emits
runtime warnings for elements outside the bounded preflight scan.

Initial route selection prefers an exact format-specific conversion and, for
video, a certified same-category container stream copy before any elementary
extraction or re-encode. Generic GZIP/BZIP2/XZ remain available in the selector
but are the default only when no format-specific profile exists.

An abandonment test reloads the page during a real large streaming conversion.
The next app start removes the locked job's released `within-*` partial while an
unrelated browser-storage sentinel remains unchanged, proving cleanup is scoped
to app-owned entries.

Development conversions, stress fixtures, browser profiles, and validation
copies stay under this repository's `fixtures/stress/`, `outputs/`, and `work/`
directories. Each browser smoke test deletes its copied output in teardown, each
category profiler cleans its generated fixtures and converted copies in a
`finally` block, and `npm run clean:generated` performs the same bounded,
project-local cleanup manually. Compact JSON/CSV/HTML evidence is retained under
`outputs/reports/`; `npm run clean:reports` keeps only the newest passing and
newest failing record per profile, destination mode, and distinct source
fixture, so a short A/B benchmark cannot erase multi-gigabyte evidence.

## Media decisions and limitations

The current media core is deliberately small. It enables only the documented
AIFF, AMR, AVI, FLAC, FLV, raw H.264, raw HEVC, raw MPEG-2 video, raw MPEG-4 Part 2 M4V,
Matroska, MOV/MP4/3GP, MPEG-TS, MP3, Ogg, and WAV demuxers; IVF, raw H.264, raw
HEVC, raw MPEG-2 video, raw MPEG-4 Part 2 M4V, MP3, MPEG-TS,
fragmented MP4/M4A, WAV, AIFF, AMR, FLAC, and WebM muxers; the required audio and
H.264/HEVC/MPEG-2 decoders; PCM,
including signed 16-bit big- and little-endian PCM, FLAC, LAME MP3, OpenCORE AMR-NB, libopus, reference libvorbis, MPEG-4 Part 2, and
libvpx VP8/VP9 encoders; libswresample; libswscale; and the
necessary parsers and bitstream filters. It stream-copies compatible HEVC and
AAC packets plus certified AV1/Opus or AV1/Vorbis Matroska streams, performs real bounded audio decode/resample/encode pipelines, or
decodes H.264/HEVC video and performs a real video encode.

The lossless MOV/MPEG-TS-to-MP4 planner accepts only H.264 or HEVC video plus AAC;
3GP-to-MP4 accepts the verified H.264/AAC combination.
FLV-to-MP4 accepts the verified H.264/AAC combination, and AVI-to-MP4 accepts
the verified MPEG-4 Part 2/MP3 combination. M4A extraction
from MKV, MOV, 3GP, MPEG-TS, FLV, or MP4 accepts AAC. WAV extraction from MKV,
MOV, 3GP, MPEG-TS, FLV, or MP4 performs
genuine AAC decode, libswresample conversion, and PCM s16le encoding. A different codec is
rejected before the muxer writes media data, with a readable explanation that a
verified bounded re-encoder is not installed; it is never silently dropped or
passed to an incompatible container.

When saving MKV as **raw AAC**, review the track language and the
startup warning. ADTS keeps the first eligible AAC track but cannot
store the instruction to skip initial samples. Extra audio may play.
Choose **Switch to M4A** to keep multiple AAC tracks and declared
startup skips. This is offered only for a compatible file or batch;
the converter never changes your selection automatically. Playback
depends on the player honoring M4A edit lists.

All raw AAC exports from MKV, and M4A exports from MKVs up to
128 MiB, use a 24 MiB fixed
WebAssembly JSPI engine with one reusable 256 KiB reader and a bounded
direct writer. Larger M4A inputs retain the general engine, which was
faster in the [full-file comparison](evidence/2026-12-21-mkv-audio-copy.html).
The split is a routing policy, not a measured break-even point. Both
routes were tested with a 2,958,573,265-byte MKV. On that input the
raw file was 248,826,595 bytes, the M4A was 249,428,010 bytes, and
only M4A signaled the 105.375 ms startup skip. Neither output includes
video. See [all timings and failed trials](evidence/2026-12-21-mkv-audio-copy.csv).

MKV → M4A copies AAC audio, **not video**. If the bounded MKV header
inspection (up to 64 KiB) identifies a declared AAC codec delay, the
worker writes an [audio edit](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#initialization-segments)
in track ticks and corrects the fragment seek offsets. The extra 36 bytes
per edited track describe which initial samples to skip, not additional
encoded sound. A 128 KiB reusable workspace handles each metadata box;
media payloads pass through incrementally. Unsupported layouts, oversized
boxes, more than 32 tracks or delays over one second on this correction
path fail instead of growing that buffer. Undetected delay, arbitrary
edits and trailing padding are not covered. Video, subtitles, attachments
and chapters are excluded. This does not correct the separate MPEG-TS
timing limitation.

On the [full MKV extraction test](evidence/2026-12-20T15-05-59-196Z-m4a-original-summary.html),
three same-session saves and one clean-session save took 3.254–3.376 s
each to copy the Hindi HE-AAC 5.1 audio from 2,958,573,265 B to 249,428,010 B.
The first save matched every AAC packet and the full reference decoded
audio, including a 5,058-sample initial skip. Subsequent saves were
byte-identical. Peak full Chrome tree above blank: 187.355 MiB with one
256 KiB reusable reader buffer. These headless directory-adapter timings
exclude validation and are not video transcoding benchmarks.

MKV, MP4, MOV, 3GP, MPEG-TS, and FLV can also extract the first certified AAC
stream to FLAC. These routes use the same custom AVIO callbacks and bounded
8,192-sample FIFO as standalone AAC-to-FLAC, copy compatible text and language
metadata, and explicitly warn about excluded video, additional streams,
non-artwork attachments, chapters, and container-only fields. The first bounded
JPEG/PNG cover is preserved under the common MP3/FLAC artwork policy below. FLAC losslessly
preserves the decoded signed 16-bit representation; it cannot restore data
already lost by AAC compression.

AVI-to-FLAC and OGV-to-FLAC extend the same bounded path to the verified MP3
and Vorbis combinations. They preserve the decoded signed 16-bit
representation losslessly while disclosing that FLAC cannot restore
information discarded by the source codec. Video and unrepresentable
container-only metadata are explicitly excluded rather than silently copied.

AVI-to-WAV converts the first MP3 stream through the same bounded decode,
resample, and PCM s16le pipeline while explicitly excluding video and auxiliary
streams.

An executable registry audit requires every one of the 275 public FFmpeg
profiles to disclose its route semantics and its metadata/container behavior.
Stream-copy routes must identify copying or remuxing; re-encode routes must
identify decoding/encoding or an equivalent lossless/lossy conversion; audio
extraction and container video re-encode routes must state their first/additional
stream and video-exclusion policies. This disclosure gate prevents silent or
ambiguous claims, but it does not replace independent field-retention tests.
The focused audio field-retention gate now covers one representative route for
each tag-capable destination family: WAV, FLAC, AIFF, ALAC/M4A, WMA/ASF,
MP3/ID3, Opus/Ogg, and Vorbis/Ogg. Native FFprobe must parse the genuine
destination codec and find the exact source `title` at format or stream scope;
the lossless routes also require complete decoded signed-16-bit PCM equality,
while lossy routes retain their codec/rate/quality gates. The eight-route matrix
passed in 17.5 seconds; its converted copies and Playwright state were then
removed. Raw AAC/ADTS and AMR are excluded because they cannot represent these
tags. See
`evidence/audio-metadata-retention-browser-2026-08-28.json`.

For the supplied `test.mkv`, **there is no public lossless MP4 with sound**.
The MPEG-4 Part 2 option re-encodes only the first video stream. It omits
audio, subtitles, attachments and chapters. It does not preserve variable
frame timing or rotation. To save the AAC audio or SubRip subtitles
separately, select M4A or SRT. M4A intentionally excludes video, subtitle, and attachment
streams and reports each limitation. It uses a fixed five-second fragment
duration so audio-only sample tables cannot grow with total duration. The WAV
profile converts only the first audio stream, preserves its channel count and
sample rate, and discloses the container metadata it cannot represent.

The reproducible `complex-remux-source.mkv` fixture adds VFR H.264 with a 90°
display matrix and explicit limited-range BT.709 primaries, transfer, and
matrix fields; two AAC tracks with English and Spanish language tags and
distinct dispositions; French SRT; two named chapters; a text attachment; and
container metadata. A historical
browser MKV-to-MP4 test on this H.264 fixture preserved both audio tracks, VFR packet timing,
dispositions, languages, display rotation, every explicit BT.709 field, and
compatible metadata; verified explicit warnings for the three unrepresentable
source elements; and fully decoded the output with native FFmpeg. Rebuilding
the fixture produces the same SHA-256. A separate
corrupt-MKV browser case proves FFmpeg errors reach the interface, its partial
OPFS output is removed, and a replacement worker becomes ready.
The focused Matroska field-retention gate also asserts 640×360 geometry, 1:1
sample aspect, 16:9 display aspect, TV color range, BT.709 color space,
transfer, and primaries, the exact 90° display matrix, left chroma location,
progressive field order, stream titles/languages/default disposition,
attachment filename/MIME type, chapter titles, and container title/comment.
The combined MP4 and Matroska production-browser checks passed 2/2 in 14.7
seconds, independently probed and fully decoded both outputs, matched every VFR
video frame and both AAC access-unit streams to the source, and removed both
converted copies afterward; see
`evidence/complex-matroska-field-retention-browser-2026-09-01.json`.

The same complex source now covers every other compatible stream-copy
destination. MOV and 3GP retain the 90° display matrix, all explicit BT.709
fields, geometry/aspect fields, both AAC tracks, languages, dispositions, exact
VFR decoded pictures, and exact AAC access units. MPEG-TS retains both AAC
tracks, their languages, all explicit BT.709 fields, and exact unrotated video
and audio payloads; FLV retains the first AAC track, container title, BT.709
fields, and exact unrotated payloads. Because MPEG-TS and FLV cannot represent
the display matrix, the worker now explicitly warns that rotation metadata is
excluded while compressed pixels remain unrotated. The four-route focused gate
passed 4/4 in 14.1 seconds, the complete media-options gate passed 11/11, and
the full shared-core remux suite passed 488/488. Test video capture can be
disabled with `WITHIN_TEST_VIDEO=off`, avoiding an optional recorder download
and disposable video copies. See
`evidence/complex-container-field-retention-browser-2026-09-01.json`.

A complementary cross-source matrix now checks 28 compatible stream-copy
routes into Matroska, MPEG-TS, 3GP, MOV, and FLV. Each route independently
probes the source and output, asserts every present representable geometry,
aspect, explicit color, chroma, field-order, rotation, audio-layout, language,
disposition, and title field, and also compares decoded or compressed media
payloads. The final production-browser gates passed 20/20 destination routes
in 42.5 seconds, eight Matroska routes plus two complex MOV/3GP routes in 24.3
seconds, and the shared media-options regression 11/11 in 43.4 seconds. A
repo-local native audit established that the simple H.264 fixture's reported
limited range is implicit rather than an explicit VUI declaration; explicit
BT.709 fields on the complex fixture remain fully asserted. It also confirmed
that 3GP and MOV necessarily mark the first compatible track of a media type as
default when the source has none, so the worker and public route disclosures now
state that mapping. Candidate run `33539788980` changed only the general remux
Wasm, and no-Docker publication run `33541452435` then rebuilt every FFmpeg
artifact byte-exact in 10m33s with hosted cleanup and zero retained artifacts.
See
`evidence/cross-source-field-retention-browser-2026-09-01.json`.

The next complex-source checkpoint generates deterministic MOV and 3GP inputs
from the tracked complex Matroska fixture, then converts each one through every
compatible Matroska, MPEG-TS, ISO-BMFF, and FLV destination in the production
browser. All eight routes retain exact normalized H.264 packets and every
retained AAC access-unit stream. Rotation, explicit limited-range BT.709,
geometry/aspect, languages, dispositions, and source-supported general metadata
are asserted where representable; MPEG-TS and FLV explicitly warn when rotation
is excluded, and FLV also warns when it drops the second AAC track. The focused
Chrome 152 gate passed 8/8 in 24.8 seconds under 256 KiB read/write ceilings,
one pending operation, and the fixed 128 MiB Wasm ceiling. Native FFmpeg was
used only to generate the small deterministic fixtures and independently inspect
browser outputs. Both generated inputs, all eight outputs, and browser artifacts
were deleted afterward. See
`evidence/complex-iso-source-field-retention-browser-2026-09-05.json`.

Complex MPEG-TS and FLV origins now have the same field-level treatment across
their eight compatible destinations. The deterministic MPEG-TS source retains
two AAC tracks with `eng`/`spa` descriptors; the deterministic FLV source
retains one AAC track plus title/comment metadata. Production Chrome 152 passed
8/8 in 27.0 seconds with exact normalized H.264 and retained AAC access-unit
payloads, decoded-picture equality, container-specific language/default/title
mappings, bounded 256 KiB I/O, one pending operation, and fixed 128 MiB Wasm.
This audit also repaired the AAC validator: `aac_adtstoasc` is now applied only
to ADTS-bearing `.aac` and MPEG-TS inputs, preventing non-ADTS comparisons from
passing as two empty hashes. The complete affected extraction/remux regression
then passed 46/46 in 1.4 minutes. Both generated sources, all outputs, packet-level
diagnostic copies, and browser artifact files were removed. See
`evidence/complex-transport-source-field-retention-browser-2026-09-06.json`.

Complex AVI, genuine WebM, and genuine Ogg-video origins now close the remaining
source-container field matrix. Byte-repeatable fixtures carry MPEG-4 Part 2 plus
two MP3 tracks, AV1 plus two Opus tracks and WebVTT, and Theora plus two Vorbis
tracks respectively. The WebM source also carries two chapter ranges; every
source keeps the titles, languages, dispositions, comments, and geometry its
container actually represents. Production Chrome 152 passed 3/3 in 16.8 seconds
with exact compressed video, both compressed audio streams, WebVTT packets,
decoded pictures, zero warnings, 256 KiB I/O ceilings, one pending operation,
and fixed 128 MiB Wasm. The first repeatability audit found random WebM segment
UIDs and Ogg serials; `+bitexact` fixed both, after which consecutive source
bytes and hashes matched. The complete Matroska remux slice then passed 11/11 in
27.7 seconds. The old test that copied a Matroska file to a `.webm`
name was removed and is not counted as WebM evidence. All generated inputs and
outputs were deleted. See
`evidence/complex-legacy-web-source-field-retention-browser-2026-09-06.json`.

AVI output is public for the exact compatible subset: Matroska, MP4, MOV, 3GP,
or MPEG-TS containing MPEG-4 Part 2 video, with MP3 audio copied where valid;
3GP is video-only. It packet-copies compressed streams without decoding or
re-encoding. A project-owned FFmpeg 8.1.2 option rolls
OpenDML RIFF segments at 8 MiB, bounding retained packet-index payload near
16 MiB even for minimum-size chunks, while a reserved master index covers
outputs through 128 GiB. A 159,417,989-byte production-Chrome fixture passed
3/3 in 1.075-1.142 seconds, produced the same 161,046,620-byte AVI and SHA-256
each time, and peaked at 204.473 MiB incremental complete-Chromium private
memory. Independent validation found 20 genuine OpenDML segments (8,560,640
bytes maximum), exact MPEG-4/MP3 packet hashes, full native decode, midpoint
seek, correct field retention/exclusions, cancellation cleanup, and forced-write
failure cleanup. See `evidence/avi-output-feasibility-2026-09-08.json` and
`evidence/compatible-avi-copy-2026-09-08.json`. Hosted no-Docker run
[34177452654](https://github.com/tanishqbaweja/fileconverter/actions/runs/34177452654)
then reproduced the AVI-capable core and all five unchanged specialist FFmpeg
modules byte-for-byte in 12m11s. The recipe isolates the new AVI muxer by
reconstructing those specialists with their historical AVI-output-disabled
configure surface; cleanup passed and no run artifact remains.

The source-expansion gate used five 177,146,977-199,649,420-byte inputs. Each
route passed three production-Chrome runs in 1.440-2.878 seconds and stayed at
or below 249.1 MiB incremental complete-Chromium private memory. Exact MPEG-4
packets, exact MP3 packets where present, full decode, repeatable output,
22-24 genuine OpenDML segments, fixed 32 MiB Wasm, 256 KiB I/O, cancellation,
and injected-write cleanup all passed. Parallel packet-copy generation created
the five stress sources in 5.25 seconds; all generated fixtures, converted
copies, raw reports, browser artifacts, and the downloaded candidate were then
deleted. See `evidence/compatible-avi-source-expansion-2026-09-08.json`.
Hosted no-Docker run
[34215789337](https://github.com/tanishqbaweja/fileconverter/actions/runs/34215789337)
then rebuilt all six FFmpeg modules byte-for-byte from pushed commit `12e42ac`,
passed hosted cleanup in 13m34s, skipped mismatch upload, and retained zero
artifacts.

At its September 8 certification, the AVI packet-copy core accepted compatible
MPEG-2 video from Matroska, MP4, MOV, and MPEG-TS, with MP3 retained when
present. The Matroska route is now withheld for current-browser memory; the
other certified AVI sources remain public. Four focused
production-Chrome conversions and the full nine-case AVI success regression
passed. A deterministic 215,339,432-byte MPEG-2/MP3 Matroska source passed
three runs in 2.512-3.133 seconds at 232.348 MiB worst incremental
complete-Chromium private memory. Every run produced the same genuine
227,904,768-byte AVI with exact compressed video/audio packets, full native
decode, midpoint seek, 27 indexed OpenDML segments, 256 KiB I/O, one pending
operation, fixed 32 MiB Wasm, and cancellation cleanup. H.264 AVI is not
advertised because its required bitstream treatment depends on the source and
native trials exposed AVI interoperability warnings. See
`evidence/compatible-avi-mpeg2-2026-09-08.json`.
Hosted no-Docker run
[34243934210](https://github.com/tanishqbaweja/fileconverter/actions/runs/34243934210)
then rebuilt all six FFmpeg modules byte-for-byte from pushed commit `27633bc`
in 13m31s, passed hosted cleanup, skipped mismatch upload, and retained zero
artifacts.

Attached-picture retention now closes the last M-03 gap for the current public
profiles. All eight container-to-Matroska routes preserve up to eight bounded
JPEG/PNG pictures by copying their compressed bytes into native Matroska
attachments without image decode or re-encode. The primary cover is exposed by
FFmpeg-compatible players as `attached_pic`; unsupported, oversized, malformed,
or excess pictures are explicitly excluded. Production Chrome matched the exact
178-byte PNG hash, every decoded H.264 picture, and every AAC access unit while
holding I/O to 256 KiB, one pending operation, and fixed Wasm. The affected
Matroska gate passed 14/14, and the no-Docker publication run reproduced every
FFmpeg artifact byte-for-byte. See
`evidence/matroska-attached-picture-browser-2026-09-06.json`.

The MPEG-4 video profile is intentionally narrow: it accepts YUV420P H.264 or
HEVC and converts only the first non-attached video stream. Automatic mode uses
the certified 2 Mbit/s policy; the conversion controls can instead select a
bounded bitrate, proportional no-upscale width cap, no-upconvert frame-rate cap,
and smaller/balanced/higher quality policy. It
explicitly excludes audio, subtitles, attachments, and chapters. Its current
evidence includes the protected 2,958,573,265-byte fixture, so the normal selector exposes it.
The VP8 profile similarly converts the first video stream to a video-only WebM,
bounds automatic output to 640 pixels wide, uses four decoder threads, four encoder
threads, four token partitions, realtime deadline, `cpu-used=8`, and zero
lookahead, and reports excluded audio, subtitles, attachments, and chapters.
It is loaded from a dedicated eight-worker pthread module so audio and remux
routes do not pay that pool's memory cost.

Every public video re-encode route exposes the same validated controls: automatic
or VP8/VP9/MPEG-4/Theora where its destination container permits it, automatic or
320/480/640-pixel proportional no-upscale width, automatic or 300/600/1,000/
2,000/4,000 kbit/s, automatic or 15/24/25/30 fps without frame duplication, and
automatic/smaller/balanced/higher quality. Unsupported combinations and values
are rejected independently by the browser, worker, and native Wasm wrapper.
Automatic retains the previously certified fastest profile unchanged.

Fresh H.264, AV1, MPEG-2, and HEVC video encoding is not implemented by the
published media engines. H.264/MPEG-2/HEVC decode and compatible packet-copy
coverage is not encoding coverage. The media core also installs no AV1/VP8/VP9
software video decoder: their certified copy/wrapping/extraction paths do not
establish a re-encode fallback, and separate image codecs do not supply one.
The source-bound inventory is
[`evidence/media-output-encoder-inventory-2026-10-03.json`](evidence/media-output-encoder-inventory-2026-10-03.json).

An unpublished MPEG-2 qualification profile now uses the actual selector, stream
plan and Convert button in localhost test mode. It remains absent from normal
public selection and automatic fallback. Its current settings are fixed at
4 Mbps, source dimensions and constant source timing; compatible companion
streams are checked for copying rather than silently discarded. It stages into
quota-checked browser-private storage, retires the codec worker, then copies to
the selected destination with one backpressured 512 KiB buffer. The headless
directory adapter is not native OS-picker or manual coverage. The 12-second UI
case independently validated 288 frames and measured 238.34 MiB incremental
whole-Chromium private memory; this is not original-file/near-10 GB or public
acceptance. See
[`evidence/2026-10-23-mpeg2-private-ui.json`](evidence/2026-10-23-mpeg2-private-ui.json).
Do not promote this profile until its remaining options, preservation, recovery,
scaling and browser gates pass.

These are explicit M-04 implementation/feasibility gaps, not new measured
unsupported decisions. An isolated OpenH264 Wasm candidate now performs genuine
H.264 encoding with validated timing, quality, audio and metadata on small
fixtures and a 105 MB 720p fixture. It is **not published**: the formal
whole-Chromium memory trials reached 268.43 and 269.17 MiB above stabilized
blank baselines, exceeding the unchanged 250 MiB cap. One lower BYOB result
did not repeat reliably. A fixed 32 MiB variant retained identical validated
output across three runs, but the third reached 423.95 MiB, dominated by a new
249.86 MiB Chromium utility process. That process is included in the total;
the earlier PID's subtype was not retained and the candidate remains rejected.
Targeted diagnostics now observe a 236.93–244.77 MiB
`on_device_model.mojom.OnDeviceModelService` near three minutes after Chrome
startup—even on a blank page that never loads the converter. This independently
identifies a browser-startup allocation, not a retrospective proof of the old
PID or permission to omit it. No browser flags, acceptance baseline, encoder
settings or memory limit were changed. See
[`evidence/h264-utility-diagnosis-2026-10-04.json`](evidence/h264-utility-diagnosis-2026-10-04.json),
[`evidence/h264-private-memory-32-2026-10-04.json`](evidence/h264-private-memory-32-2026-10-04.json),
[`evidence/h264-private-memory-2026-10-04.json`](evidence/h264-private-memory-2026-10-04.json)
and [`REMAINING_WORK.md`](REMAINING_WORK.md) for failures and remaining gates.

The private H.264 candidate's dynamic-dimension guard is now browser-validated:
it rejects a changing-resolution stream explicitly instead of silently resizing
it. Failure after 247,808 written bytes removes the partial result, and the
ordinary timing/quality/audio regression still passes. This safety fix does not
resolve the memory gate or publish H.264 encoding; see
[`evidence/h264-dimension-fix-validation-2026-10-04.json`](evidence/h264-dimension-fix-validation-2026-10-04.json).

The first controlled whole-library LTO speed experiment is **rejected**:
three identical 105 MB/720p browser jobs per binary produced byte-identical
outputs, but median job time increased from 27.011 to 28.403 seconds (5.15%
slower in this trial). Both narrow three-run process-tree gates stayed under
250 MiB; this does not erase earlier startup-overlap failures or certify
multi-gigabyte H.264 encoding. Explicit low complexity was also rejected as a
no-op because it is already the pinned encoder default. LTO remains private,
opt-in and off by default. See
[`evidence/h264-library-lto-comparison-2026-10-04.json`](evidence/h264-library-lto-comparison-2026-10-04.json)
for exact settings, hashes, full measurements and cleanup limitations.

A bounded 15-second CPU diagnostic now points to OpenH264 encoder stacks
(about 79% of sampled time), not sampled I/O stacks (under 1%). The top scalar
background/SAD function accounts for 7.46% of that window. The full genuine
conversion still matches the baseline output exactly; sampling is a partial
diagnostic, not OS CPU utilization, a speed result or release acceptance.
See [`evidence/h264-cpu-diagnostic-2026-10-04.json`](evidence/h264-cpu-diagnostic-2026-10-04.json).

A separate private exact-result SIMD helper now targets that SAD/background
hotspot. It is now available behind the private, off-by-default
`WITHIN_H264_VAA_SIMD=1` build option. The pinned no-Docker
arithmetic workflow passed 132,101 actual-Wasm cases against the exact upstream
scalar function, including all byte pairs in two patterns, signed sums,
stride/layout edges, overflow, canaries and a Wasm-end boundary. The initial
heap-export harness failure is retained, not hidden. Arithmetic equality is
a prerequisite, not a file-conversion speed, memory or release result.
See [`evidence/openh264-vaa-arithmetic-2026-10-04.json`](evidence/openh264-vaa-arithmetic-2026-10-04.json).

The genuine production-browser SIMD A/B is now complete: all six outputs match
exactly and stay under the strict narrow memory gate, but median time increased
from 23.916 to 26.116 seconds (9.2% slower in this trial). SIMD is rejected as a
speed optimization and stays off by default. The scalar static tool remains
selected; no public H.264 route is added. Both full reports and exact native
build/proof provenance are retained in
[`evidence/h264-vaa-simd-comparison-2026-10-04.json`](evidence/h264-vaa-simd-comparison-2026-10-04.json).

A targeted diagnostic of that rejected module found lower VAA sampled share
(7.462% historical scalar versus 1.667% SIMD), not matched-frame or end-to-end
speed evidence. Its identical output and 235.570 MiB whole-tree increment pass
only the instrumented narrow gate. Full-node aggregation identifies remaining
SAD/SATD targets. A separate pinned-scalar SAD SIMD proof passed 529,564 compiled
cases; warm primitive ratios were 1.477x for 8x8 and 2.923x for 16x16. These
are hosted Node/V8 microbenchmarks, not browser file throughput. No production
codec, public profile or quality setting is changed. Compiled evidence and
cleanup: [`evidence/openh264-sad-arithmetic-2026-10-04.json`](evidence/openh264-sad-arithmetic-2026-10-04.json).
See [`evidence/h264-vaa-cpu-comparison-2026-10-04.json`](evidence/h264-vaa-cpu-comparison-2026-10-04.json)
and the current [remaining-work audit](REMAINING_WORK.md).

The proven SAD helper is now available only behind private
`WITHIN_H264_SAD_SIMD=1` (default 0). It refuses combination with rejected VAA
SIMD and preserves all codec settings. Its exact proof and source provenance
are included in the private build manifest and corresponding-source bundle;
full release-gate testing is still required.

The first genuine default-setting SAD browser A/B passed its narrow private
gate: median 25.586 -> 24.265 seconds (5.16% lower), with all six outputs
byte-identical and whole-Chromium increments <=234.105 MiB. One candidate
run was slower; this is not a cross-machine speed guarantee or public release.
The default/public engines remain unchanged while clean/startup-overlap,
direct/recovery, larger-file, controls/fidelity and legal/release gates remain
open. Full reports and cleanup are retained in
[`evidence/h264-sad-simd-comparison-2026-10-04.json`](evidence/h264-sad-simd-comparison-2026-10-04.json).

MP4 and QuickTime MOV use those same optimized VP8 and VP9 cores. Their first
non-attached H.264 or HEVC video stream is genuinely decoded, proportionally
downscaled when wider than 640 pixels, and re-encoded to video-only WebM; AAC or
other audio, extra video, subtitles, attachments, and chapters are explicitly
excluded with warnings. Small H.264/AAC browser fixtures prove both container
paths, while 147 MiB high-bitrate H.264/AAC sources exercise bounded streaming,
downscaling, complete decode, repeatability, and cleanup in three-run Chrome
profiles.

The automatic, smaller, and balanced VP9 profiles use a separate lazy-loaded
eight-worker module, so selecting VP8, audio, or stream-copy never downloads or
starts the VP9 specialist. Explicit higher-quality VP8/VP9 uses a separate
four-worker/two-codec-thread module. On the 181,825,549-byte maximum-settings
VP9 stress source, that topology completed three repeatable runs in 397.7–399.7
seconds at 232.9 MiB peak incremental process-tree private memory; the rejected
eight-worker higher-quality topology was faster at 348.6–351.9 seconds but
exceeded the unchanged 250 MiB limit at 264.1 MiB.
Automatic VP9 retains the same 640-pixel width, 600 kbit/s, realtime,
`cpu-used=8`, and zero-lookahead bounds while enabling row multithreading and
two tile columns.
The VP9 encoder uses four threads. Inputs wider than 1,280 pixels limit only the
memory-heavy decoder to two threads; the downscaled encoder stays four-threaded.
This topology improved the 136 MiB M2V benchmark from 85.49 to 69.06 seconds
and the 181.8 MB high-resolution MKV benchmark from 355.59 to 330.23 seconds
without increasing the 96 MiB Wasm ceiling.

The OGV profiles use the matching bounded VP8 or VP9 module to decode the first
Theora video stream while copying the first Vorbis audio stream losslessly into WebM.
They preserve compatible audio language and general metadata, scale video wider
than 640 pixels, and explicitly excludes unsupported additional streams and
chapters. The OGV-to-WAV route decodes the first Vorbis stream to PCM s16le and
discloses the excluded video stream.

Raw MPEG-2 elementary streams are inspected with FFmpeg's bounded stream-info
probe so sequence-header dimensions and frame rate are used instead of the raw
demuxer's generic defaults. The site converts their decoded YUV 4:2:0 frames to
either 2 Mbit/s MPEG-4 Part 2 MP4 or realtime 600 kbit/s VP8/VP9 WebM. Elementary
streams have no audio, chapters, attachments, or container metadata to carry.
They can also be wrapped directly in video-only MPEG-TS without decoding. The
wrapper synthesizes presentation timestamps from MPEG-2 picture temporal
references, including B-frame display order. Conversely, MKV, MP4, MOV, AVI,
and MPEG-TS can extract their first certified MPEG-2 video stream without
re-encoding. Extraction excludes every other stream and container-only field;
independent tests compare every decoded frame because raw M2V cannot preserve
container timestamps or metadata.

Raw MPEG-4 Part 2 M4V uses the same bounded AVIO path and the native FFmpeg
parser's B-frame-aware timestamp reconstruction. It is packet-copied directly
into fragmented, video-only MP4 without decoding or re-encoding. Conversely,
MKV, MP4, MOV, and AVI can extract their first certified MPEG-4 Part 2 video
stream directly to M4V. Audio and all container-only fields are explicitly
excluded. Browser tests compare every decoded frame, and the large-file gate
fully decoded all 1,440 frames in every output.

**Choosing WebM for a large file.** An automatic switch checks both codec
compatibility and the tested size of the proposed route. This applies to
copying compatible video and to falling back to an encoder. A generic
WebM choice will not switch to an unverified larger copy; selecting
compatible copy on an incompatible input will not start an oversized
video-only encode. Review the stream plan and the tested size before saving.
For MKV → WebM stream copy the selector and worker enforce a limit of
222,942,211 bytes **per input**, including batches. A [5.38 GB test](evidence/2026-12-20T21-02-46-104Z-webm-scale-5gb-comparison.html)
stopped after 3.63 GB of reported output at 265.32 MiB above blank.
The browser removed the partial file. The on-device model service was
included at the cutoff; it later occupied 271.97 MiB on its own. This
doesn't establish a new limit for MP4 → WebM copy (tested to 170,433,726
bytes) or for video re-encoding. The [earlier 265 MB experiment](evidence/2026-12-20T20-59-51-016Z-webm-scale-control.json)
was a single run with an offline correction to its tag comparison,
not the three repeats and recovery needed to change the MKV limit.

Certified AV1, VP8, and VP9 Matroska input uses a lossless route: it
skips the decoder-oriented stream-analysis pass and packet-copies every
WebM-compatible video stream plus Opus or Vorbis audio directly into WebM. The
legacy internal profile ID remains `mkv-to-webm-av1` so its evidence history is
traceable, while the public label and current behavior are codec-generic. The
live WebM layout
uses five-second or 5 MiB clusters and omits duration/cue indexes so muxer memory
cannot grow with duration; sequential playback remains valid, while accurate
seeking may require a player scan. The newly published binary copied a genuine
170,427,228-byte 1,920×1,080 VP9/Opus Matroska source three times in 1.42–1.79
seconds with 32 MiB Wasm and 206.7 MiB worst complete-Chromium incremental
private memory. Every run produced the same 170,426,113-byte output; all 1,440
decoded frames and decoded Opus samples matched the source SHA-256 exactly.
Small production-browser VP8 and VP9 gates also matched every compressed video
and audio packet. The prior certified path was blocked because the bounded core
has no VP9 decoder, so this is recorded as new fast stream-copy coverage—not as
a fabricated re-encode speedup. Generated sources and outputs were deleted;
compact evidence is in `evidence/compatible-webm-copy-2026-09-07.json`.

Certified AV1, VP8, or VP9 plus Opus or Vorbis in MP4 now uses the same
lossless packet-copy WebM path. A 170,433,726-byte VP9/Opus MP4 passed three
OPFS runs in 1.53–1.86 seconds at 206.2 MiB worst incremental complete-Chromium
private memory and three direct-save runs in 2.30–2.64 seconds at 219.1 MiB.
The output was byte-repeatable, every compressed stream and all 1,440 decoded
video frames/audio samples matched the source, and the 336-sample MP4 Opus
priming case decoded exactly. Direct saves use the reusable asynchronous BYOB
reader; the synchronous reader and 1 MiB coalescing trials were rejected at
316.6 MiB and 358.3 MiB. Hosted no-Docker run
[34899740113](https://github.com/tanishqbaweja/fileconverter/actions/runs/34899740113)
reproduced the published engine byte-for-byte at commit `0c8bc78`, skipped
mismatch upload, cleaned its build tree, and retained zero artifacts. Generated
sources, converted copies, browser profiles, and the obsolete mismatch artifact
were deleted. See
`evidence/av1-mp4-webm-browser-acceptance-2026-09-15.json`.

Certified MP4, MOV, 3GP, MPEG-TS, FLV, AVI, WebM, and OGV inputs can also use
the fastest lossless route into Matroska: compatible video, audio, subtitle,
attachment, chapter, stream, and general metadata are packet-copied without a
decode/re-encode pass. Bounded JPEG/PNG attached pictures use the same fast
byte-copy principle and are represented as native Matroska cover attachments.
The asynchronous 256 KiB BYOB reader avoids retaining a
second source-sized Blob. Across 24 Chrome stress runs on 137,218,662- to
222,941,314-byte inputs, conversion completed in 0.87-1.67 seconds at
166.2-183.7 MiB worst incremental private memory with 32 MiB Wasm and one
pending write. Seven routes use bounded live Matroska; AVI uses five-second/5
MiB clusters with a compact cue index because FFmpeg live mode writes invalid
VFW duration metadata. Full native decoded-stream or compressed-packet hashes
matched every source, outputs were repeatable, and category cleanup deleted all
generated media and converted copies.

Certified MP3 audio in MKV, MP4, MOV, AVI, MPEG-TS, or FLV also takes a direct
packet-copy path: only the first compatible MP3 stream is read, while video,
additional audio, subtitles, attachments, data, and chapters are explicitly
excluded. Header-complete MKV, MP4, MOV, and AVI inputs skip decoder-oriented
stream analysis; MPEG-TS and FLV use a bounded 2 MiB probe because those
containers do not fully declare the audio stream in their headers. Three Chrome
runs per route on 181,340,062–185,645,300-byte sources completed in 1.20–2.14
seconds with 32 MiB Wasm and 214.9–243.9 MiB worst incremental process-tree
private memory. All eighteen outputs retained the same exact MP3 packet SHA-256,
fully decoded with native FFmpeg, and were deleted with the six large sources.
Standalone MP3 cannot represent container timing/trim, language, or every
container-only field; compatible text fields are mapped to ID3 where possible,
and the first bounded JPEG/PNG cover is retained under the policy below.

Certified AAC audio in MKV, MP4, MOV, 3GP, MPEG-TS, or FLV takes the same
lossless packet-copy route into raw ADTS AAC. Only the first compatible AAC
stream is retained; video, other audio, subtitles, attachments, data, and
chapters are explicitly excluded. The AAC worker uses a reusable 256 KiB BYOB
input buffer because synchronous Blob reads retained transient per-read buffers
and pushed FLV to 291.4 MiB. The bounded reader reduced the final six-route
range to 175.7–211.3 MiB while completing 140–143 MiB-class inputs in
0.35–1.08 seconds with 32 MiB Wasm. All eighteen outputs contained the same
3,049 access units and exact normalized payload SHA-256. Raw ADTS cannot retain
container timing, language, artwork, dispositions, or container-only metadata;
compatible general text fields are written as ID3v2 where representable.

The [raw video source preview](evidence/2026-12-20T14-25-44-885Z-elementary-video.json)
uses one read of up to 64 KiB in a short-lived worker. It inspects the
first H.264 or HEVC sequence parameter set, an MPEG-2 sequence header with
its extension, or a rectangular MPEG-4 Part 2 visual object layer. This is
a header preview, not a full decode. It reports dimensions after declared
cropping and a frame rate only when established by the inspected fields.
It does not infer duration, average bitrate, or later changes to the stream.
Truncated, unsupported or missing headers leave inspection unconfirmed.
The conversion plan distinguishes reconstructed timing from the source,
including the 25 fps policy on the raw HEVC-to-WebM route.

Raw Annex B H.264 input uses bounded AVIO reads of at most 262,144 bytes.
It can be stream-copied into fragmented MP4 or decoded and re-encoded
as VP8/VP9 WebM with adjustable defaults of 600 kbit/s and a 640-pixel
width limit. For WebM output, the limit is 145,801,019 bytes per raw
H.264 file. Both paths require a progressive header clock.
Conversely, MKV, MP4, MOV, 3GP, MPEG-TS, and FLV can extract their first
certified H.264 video stream without re-encoding. Audio, subtitles,
attachments, chapters, extra video, and data streams are explicitly excluded.
Elementary H.264 cannot carry container timestamps or metadata. The
extraction tests compare decoded-frame SHA-256 to verify picture
preservation without claiming that container timing survives extraction.
WebM is lossy and is checked separately for timing and visual similarity.

MKV → raw HEVC has an enforced input limit of **148,952,609 bytes per
file**. The [selector and worker](evidence/2026-12-20T17-20-04-267Z-mkv-publication-ui.json)
reject larger inputs before opening a destination. A batch containing
one such MKV cannot use this route. On the 2,958,573,265-byte original
the existing extractor exceeded the memory limit. Two experimental
writers produced eight byte-identical full outputs, but one failed
recovery at 418.488 MiB and the other failed the third repeat at
296.344 MiB. [Measurements](evidence/2026-12-20T17-12-00-451Z-mkv-hevc-repeat-comparison.html).
Neither replacement ships. This cap does not apply to MP4, MOV or
MPEG-TS inputs, which have different evidence.

For certified HEVC video in MKV, MP4, MOV or MPEG-TS, the first
non-attached HEVC stream is packet-copied directly to Annex B
elementary output while audio, subtitles, attachments, data, additional video,
chapters, and container-only metadata are explicitly excluded. Three Chrome
runs per route on 148,952,609–157,710,004-byte sources completed in 2.06–3.78
seconds with 32 MiB Wasm and 195.3–212.2 MiB worst incremental process-tree
private memory. Every output retained 17,282 decoded frames, had a repeatable
hash, fully decoded natively, and was deleted after validation. Raw HEVC input
to MP4 is intentionally not advertised: native and browser experiments retained
all packets but could not reconstruct lossless B-frame presentation order from
an elementary stream without container timestamps.

Raw Annex B HEVC can instead take a genuine lossy VP8 WebM route. The browser
decodes all 17,282 stress frames, proportionally downscales 1,920×804 video to
640×268, and encodes 600 kbit/s VP8 while explicitly reconstructing elementary-
stream timing at 25 fps. Three 134,752,786-byte Chrome runs completed in
230.95–234.74 seconds at 240.945 MiB worst incremental process-tree private
memory, with repeatable 52,300,521-byte output, full native decode, bounded
256 KiB I/O, one pending operation, cancellation, write-failure cleanup, and no
retained converted media. A post-cancellation-fix Chrome 153 remeasurement of
the same browser-private output mode passed 3/3 in 236.95–246.10 seconds at
241.711 MiB worst memory, with the identical output hash and full native
decode; see `evidence/hevc-to-webm-current-chrome-2026-09-24.json`. The faster
eight-worker candidate completed in
155.79–156.92 seconds but reached 253.871–274.039 MiB and was rejected. VP9 is
not public: its four-worker run reached 264.082 MiB, while the single-thread
trial took 561.44 seconds and left only 0.246 MiB of unverified headroom. See
`evidence/raw-hevc-webm-feasibility-2026-09-09.json`. Hosted no-Docker run
[34390070004](https://github.com/tanishqbaweja/fileconverter/actions/runs/34390070004)
rebuilt all six FFmpeg modules byte-for-byte from pushed commit `082b050` in
13m15s, passed cleanup, skipped mismatch upload, and retained no artifact.

Raw AAC/ADTS input uses FFmpeg's bounded AAC demuxer. The M4A route copies AAC
frames without re-encoding, removes the ADTS transport headers with
`aac_adtstoasc`, and writes equivalent elementary payload into fragmented M4A.
The WAV and FLAC routes genuinely decode AAC, resample to stereo PCM s16le, and
write bounded PCM or losslessly compressed decoded audio. Raw ADTS has no
container artwork, chapters, language tag, or general metadata to preserve.

Raw `.amr` input is limited to certified 8 kHz mono AMR-NB. The pinned FFmpeg
source build applies the audited `amr-bounded-packets.patch`, which replaces
partial raw packet reads with complete-frame batches capped at 32 KiB. This
prevents a frame from being split at a 256 KiB AVIO refill boundary and avoids
millions of tiny demux packets. PCM output is accumulated in fixed
8,192-sample FIFO batches; FLAC uses its codec frame size. Both outputs decode
to the same exact PCM SHA-256 as native FFmpeg. Separately, pinned `.awb`
input accepts certified mono 16 kHz AMR-WB in 3GP/ISOBMFF and converts it to
WAV, FLAC, AIFF, MP3, AAC, Opus, Ogg Vorbis, or WMA2 through the same bounded pipeline. Native and Wasm floating-point
AMR-WB decode differ only by rounding and passed full-timeline 154.179 dB
APSNR; arbitrary AMR-WB container variants remain outside these two profiles.
A second pinned Docker export matched all 17 published FFmpeg engine files
byte-for-byte. The AMR-WB-capable core SHA-256 is
`9CC4841CA32E8CC592633070760395E7DE6CCA4F974EEECDDCA004ACBD32FEE9`;
the profile synchronizer has a read-only `--check` mode so verification cannot
silently rewrite the published manifest.

AIFF PCM, Ogg Vorbis, and Ogg Opus can also be written as FLAC through the
same bounded decoder, resampler, FIFO, and direct-output callbacks. Signed
16-bit AIFF remains sample-exact. Vorbis and Opus cannot regain information
discarded by their source codecs, so their FLAC results are independently
checked against the decoded source with APSNR rather than byte-comparing the
compressed streams. Compatible text comments are copied; container-only chunks
are explicitly outside these audio-only profiles, while the first bounded
JPEG/PNG cover is retained in FLAC under the common artwork policy below.

M4A (AAC or 16-bit ALAC), raw AAC, raw AMR-NB, MP3, FLAC, WAV, WMA2, Ogg
Vorbis, and Ogg Opus can be written as genuine AIFF containing signed 16-bit
big-endian PCM. These routes reuse the bounded decoder/resampler/FIFO pipeline,
write directly to the destination through coalesced callbacks, and never retain
a complete input or output in memory. Lossless 16-bit inputs remain sample-exact;
lossy sources are independently compared against their decoded source with a
60 dB minimum APSNR gate. AIFF cannot preserve every container tag, artwork,
chapter, language, or additional-stream field, so those exclusions are explicit.

M4A (AAC or 16-bit ALAC), raw AAC, MP3, FLAC, WAV, WMA2, AIFF, Ogg Vorbis,
and Ogg Opus can be encoded as raw AMR-NB using the pinned OpenCORE AMR encoder.
The fixed profile is the interoperable MR122 mode: 12.2 kb/s payload, 8 kHz,
mono, with one 20 ms speech frame per packet. Resampling, downmixing, encoding,
and direct destination writes stay inside the same bounded audio pipeline; the
16,384-sample FIFO is preallocated and grows only if its existing free space is
insufficient. AMR is a narrowband speech format, so stereo, high frequencies,
lossless identity, container metadata, artwork, chapters, and extra streams
cannot be preserved. AMR-WB encoding is intentionally not shipped: FFmpeg can
connect to the Apache-licensed VisualOn `vo-amrwbenc` implementation, but
VoiceAge currently identifies AMR-WB as an actively licensed patent portfolio.
The project will not publish an AMR-WB destination without explicit patent
clearance. This is a conservative distribution decision, not legal advice; the
separately certified `.awb` decoder routes do not claim an AMR-WB destination.
See the [FFmpeg encoder integration](https://ffmpeg.org/doxygen/8.0/libvo-amrwbenc_8c_source.html),
[official VisualOn project](https://sourceforge.net/projects/opencore-amr/), and
[VoiceAge portfolio notice](https://voiceage.com/Patent-Portfolio-Essential.html).

M4A (AAC or 16-bit ALAC), raw AAC, raw AMR-NB, certified AMR-WB `.awb`, FLAC, WAV, WMA2, AIFF, Ogg
Vorbis, and Ogg Opus can be encoded as genuine MP3 using pinned LAME 4.0. The
fastest certified LAME algorithm setting (`compression_level=9`) was selected
after native timing and decoded-quality comparisons. Speech at 8 or 16 kHz
keeps its source rate and uses 32 or 64 kb/s mono respectively; other mono
output uses 128 kb/s, stereo uses 192 kb/s, and other rates normalize to 32,
44.1, or 48 kHz.
Every MP3-output route also exposes a bounded advanced panel: automatic or
64/96/128/192/256/320 kb/s, automatic or 32/44.1/48 kHz, and automatic/mono/
stereo. `Automatic` preserves the source-aware policy above. The browser
contract, conversion worker, and native Wasm wrapper each enforce the same
allowlist; these controls do not expand the worker count, queue, or 32 MiB Wasm
heap. A maximum-setting 320 kb/s, 48 kHz stereo run converted the genuine
153,600,106-byte, 800-second WAV three times in 9.61-12.73 seconds at 191.7 MiB
worst complete-Chrome incremental private memory. All outputs were the same
genuine 32,002,657-byte MP3, fully decoded and quality-checked independently.
The exact focused, stress, cleanup, and no-Docker reproduction record is kept in
[`evidence/mp3-output-controls-2026-08-30.json`](evidence/mp3-output-controls-2026-08-30.json).
The browser path retains one worker, 32 MiB Wasm, 256 KiB reads, packet-sized
direct writes (1,057 bytes at the measured maximum setting), and one destination
operation in flight. The optimized
23.3-hour AMR-NB source passed 3/3 in 171.14-179.38 seconds at 168.7 MiB,
down from 417.56-428.36 seconds, while output fell from 1,342,295,469 to
335,574,477 bytes and ASDR remained 26.0269 dB. The 12.516-hour AMR-WB source
passed 3/3 in 196.35-200.97 seconds at 172.9 MiB with 25.8266 dB ASDR.
Every output was fully decoded and compared
against the decoded source with ASDR; MP3 cannot preserve lossless identity or
all container metadata, chapters, and extra streams. Compatible common text tags
and the first bounded JPEG/PNG cover are preserved where present.

MP3 and FLAC destinations share one bounded artwork path. The first attached
JPEG or PNG cover is packet-copied without decoding only when the packet is at
most 4 MiB, each side is at most 4,096 pixels, and the image is at most
16 megapixels. Additional pictures, other codecs, oversized or malformed images,
and artwork a destination cannot represent are excluded with an explicit warning.
Seven common tags (`title`, `artist`, `album`, `genre`, `date`, `track`, and
`comment`) are copied where the destination can represent them. Production
Chrome preserved the exact picture bytes and all seven tags for genuine
M4A-to-MP3, M4A-to-FLAC, and MP4-MP3 stream-copy cases; raw AAC independently
proved explicit exclusion. Chaining those genuine browser outputs back through
standalone MP3-to-FLAC and FLAC-to-MP3 also preserved the exact tags and cover
while passing full native audio decode. Deterministic Ogg Vorbis and Ogg Opus
fixtures use the standard `METADATA_BLOCK_PICTURE` representation; the demuxer
exposes that picture as the same bounded attached-picture stream. Production
Chrome also preserved its exact bytes and all seven stream-scoped Ogg comments
through Vorbis-to-MP3, Vorbis-to-FLAC, Opus-to-MP3, and Opus-to-FLAC. Only the
seven allowlisted comments are promoted to destination scope, so the base64
picture comment is not duplicated into output metadata. A 134,402,091-byte
random-access stress source passed three MP4-to-FLAC runs in 0.376-0.733 seconds
at 95.9 MiB worst incremental private memory and three MP4-to-MP3 runs in
0.234-0.551 seconds at 88.4 MiB.
Reads stayed at 256 KiB, Wasm at 32 MiB, and only one destination operation was
pending. Exact hashes, rejected higher-memory fixtures, cleanup, and the
no-Docker build record are in
[`evidence/audio-artwork-retention-2026-09-01.json`](evidence/audio-artwork-retention-2026-09-01.json).

The separate Unicode source-field matrix passed nine production-Chrome routes
from WAV, WMA, AIFF, ALAC-in-M4A, MP3, and FLAC: all 60 expected text fields
survived, including AIFF's author/copyright fields. All eight lossless-output
cases matched independent decoded PCM exactly; native MP3 and WMA references
use the same fixed-point/scalar decoder modes as Wasm rather than the host's
default float/SIMD modes. The suite runs in browser CI and checks empty OPFS
after each result. See
[`evidence/audio-source-metadata-matrix-2026-10-03.json`](evidence/audio-source-metadata-matrix-2026-10-03.json).
These small-file tag checks do not add memory/stress or artwork certification.
Other metadata fields and destination-scope mappings remain under M-08 in
`REMAINING_WORK.md`.

M4A (AAC or 16-bit ALAC), raw AMR-NB, certified AMR-WB `.awb`, MP3, FLAC, WAV, WMA2, AIFF, Ogg
Vorbis, and Ogg Opus can also be encoded as genuine raw AAC-LC. The fastest
certified native AAC search coder disables TNS, PNS, intensity stereo, and M/S
stereo after comparative ASDR testing. Standard input rates from 8 through
48 kHz are preserved; other rates are rounded upward or capped at 48 kHz.
Thirty-three isolated Chrome runs passed across eleven source cases in 12.20-583.09
seconds at 209.8 MiB worst complete-Chrome incremental private memory. The
8 kHz AMR policy was 22.38x faster than unnecessary 32 kHz upsampling in the
one-hour native benchmark and improved ASDR. Every browser result was
repeatable, fully decoded and ASDR-validated, used 32 MiB Wasm, 262,144-byte
maximum reads, at most 780-byte writes, and one destination operation in flight.
The 12.516-hour AMR-WB source passed 3/3 in 459.75-583.09 seconds with
repeatable 380,256,896-byte output and -2.70408 dB ASDR while preserving 16 kHz.
AAC is lossy and raw ADTS cannot preserve container metadata, artwork, chapters,
or extra streams.

M4A (AAC or 16-bit ALAC), raw AAC, raw AMR-NB, certified AMR-WB `.awb`, MP3, FLAC, WAV, WMA2, AIFF,
and Ogg Vorbis can be encoded as genuine Opus in Ogg with pinned libopus 1.6.1.
The measured fastest complexity setting is 0; on the protected five-minute
reference it was 55.8% faster than complexity 5 and 122.9% faster than
complexity 10 while retaining slightly higher channel ASDR. Packed float was
also 2.7% faster and materially more faithful than the rejected signed-16-bit
path. Supported 8, 12, 16, 24, and 48 kHz source rates are preserved internally,
avoiding unnecessary resampling; Ogg signals Opus at its standard 48 kHz clock.
All 33 isolated Chrome runs passed on 36,929,878-201,600,102-byte inputs in
6.08-197.74 seconds at 225.6 MiB worst complete-Chrome incremental private
memory. Outputs were repeatable, fully decoded and ASDR-validated, with 32 MiB
Wasm, 262,144-byte reads, at most 18,067-byte writes/queueing, one worker, and
one destination operation in flight. Category cleanup deleted all stress inputs,
converted copies, and the Chrome profile after retaining compact reports.

M4A (AAC or 16-bit ALAC), raw AAC, raw AMR-NB, MP3, FLAC, WAV, WMA2, AIFF,
and Ogg Opus can be encoded as genuine Ogg Vorbis with pinned reference
libvorbis 1.3.7 and libogg 1.3.6. The measured quality-4 VBR setting was 27.7%
faster and 41.5% smaller than FFmpeg's rejected experimental native encoder on
the protected five-minute reference, while retaining balanced channel ASDR.
Source sample rates through 48 kHz are preserved; this made the one-hour AMR-NB
benchmark 5.47x faster and 55.4% smaller than unnecessary 48 kHz upsampling.
All 30 isolated Chrome runs passed on 36,929,878-201,600,102-byte inputs in
16.12-243.43 seconds at 201.0 MiB worst complete-Chrome incremental private
memory, leaving 49.0 MiB below the cap. Outputs were repeatable, fully decoded
and ASDR-validated, with 32 MiB Wasm, 262,144-byte reads, at most 16,243-byte
writes/queueing, one worker, and one destination operation in flight. Category
cleanup deleted every generated stress source, converted copy, and Chrome
profile after retaining compact manifests and reports.
The 137,420,809-byte, 12.516-hour AMR-WB source passed 3/3 in 221.03-232.91
seconds at 151.0 MiB with repeatable 182,985,148-byte output and 21.117 dB ASDR.

M4A (AAC or 16-bit ALAC), raw AAC, certified AMR-WB `.awb`, MP3, AIFF, Ogg
Vorbis, and Ogg Opus can be encoded as genuine ASF/WMA2. General audio keeps
the established 48 kHz/320 kbit/s profile; mono input at or below 16 kHz uses
the measured speech profile at 32 kHz/64 kbit/s. Across six three-run one-hour
policies, the selected AMR-WB setting averaged 3.6790 seconds versus 5.2570
seconds for 48 kHz/320 kbit/s (1.43x faster), produced an 88.9% smaller file,
and improved ASDR by about 0.76 dB. The 137,420,809-byte, 12.516-hour source
passed 3/3 Chrome runs in 133.66-225.62 seconds at 157.6 MiB worst incremental
private memory. All 375,469,344-byte outputs were byte-identical, fully decoded
at -2.70643 dB ASDR, and deleted before the next run.

## Non-media engines and limitations

Archive conversion never extracts an archive tree to memory or disk. TAR.GZ,
TAR.BZ2, and TAR.XZ routes validate each USTAR header while passing TAR bytes
through browser compression streams or fixed-memory codec modules. Raw BZIP2
and XZ decompression reject corrupt, truncated, concatenated, and trailing
streams; decompression routes enforce the 64 GiB and 100:1 expansion limits.
XZ streams requesting more than 32 MiB of decoder memory are rejected.
ZIP-to-TAR and ZIP-to-TAR.GZ read the bounded ZIP32
central directory, validate every local header, path, size, method, CRC-32, and
expansion limit, and inflate one entry at a time. The TAR.GZ destination feeds
those same validated USTAR chunks directly into an awaited GZIP stream.
TAR-to-ZIP reads one USTAR entry at a time. TAR.GZ-to-ZIP performs the same
parse directly over an incrementally decompressed source; neither route creates
an intermediate TAR. Both write DEFLATE data descriptors plus a bounded central
directory. All directions reject traversal, absolute and drive-letter paths,
duplicates, encryption, ZIP64, multi-disk records, links, devices, GNU/PAX
extensions, and archive bombs. Permissions, owners, comments, and unsupported
container-specific fields are disclosed as not preserved.

TAR.BZ2-to-ZIP and TAR.XZ-to-ZIP connect the fixed-memory BZIP2 or XZ decoder
directly to that same sequential USTAR parser and ZIP writer. The nested bridge
permits one 64 KiB TAR chunk at a time and awaits every final destination write,
so neither route creates an intermediate TAR or lets decompression outrun ZIP
encoding. Compound input suffixes are removed when suggesting the final ZIP
name, including `.tar.bz2`, `.tbz2`, `.tar.xz`, and `.txz`.
ZIP-to-TAR.BZ2 and ZIP-to-TAR.XZ use the same bridge in reverse: validated ZIP
entries become deterministic USTAR chunks that feed the fixed 8 MiB BZIP2 or
48 MiB XZ engine directly. Backpressure spans ZIP inflation, TAR construction,
compression, and the final selected destination with no intermediate archive.

Raw GZIP, BZIP2, and XZ can also transcode directly in all six directions.
The source decoder feeds one 64 KiB bounded bridge into the target encoder, so
the app never writes, rereads, or retains a complete decompressed copy. The
three source codecs share one concurrently generated 256 MiB stress fixture set
instead of regenerating the same bytes for every route. Each route independently
decompresses and hashes the result, rejects corrupt or truncated source streams,
propagates destination failures, works through the direct-save and offline
paths, and deletes partial output. The six three-run Chrome gates used 159.2 to
236.2 MiB worst incremental private memory with exact repeatable output.

All six direct TAR.GZ/TAR.BZ2/TAR.XZ cross-conversions use one shared bounded
pipeline: the source codec emits at most a 64 KiB TAR bridge chunk, the USTAR
validator checks headers, checksums, paths, duplicates, entry count, and payload
limits in flight, and the destination codec cannot consume another chunk until
the selected-file write completes. The inner USTAR bytes remain exact; only the
outer compression stream changes. The BZIP2 and XZ pair uses 56 MiB combined
fixed Wasm, while routes involving GZIP use only the relevant 8 MiB BZIP2 or
48 MiB XZ module. No route creates a complete intermediate TAR or output copy.

TAR, TAR.GZ, TAR.BZ2, TAR.XZ, and ZIP-to-7Z plus 7Z-to-TAR, compressed TAR, and
ZIP use a separately lazy-loaded libarchive 3.8.9 engine with a fixed 56 MiB
Wasm heap, 256 KiB bounded source reads, 64 KiB writes, and exactly one awaited
destination operation. Compressed-TAR and ZIP producers feed validated USTAR
directly into the sequential 7Z writer; 7Z output feeds decoded USTAR directly
through GZIP, BZIP2, XZ, or the sequential ZIP encoder. No direction stores a
complete intermediate TAR. 7Z input accepts regular files and directories using
COPY, LZMA1, LZMA2, or PPMd and rejects unsafe paths, duplicates, encryption,
links, special files, unsupported codecs, more than 10,000 entries, more than
64 GiB of payload, and expansion above 100:1. Output is deterministic USTAR with
sanitized owners and permissions. 7Z creation strictly validates USTAR blocks
and stages libarchive's seekable encoded payload through synchronous bounded
OPFS scratch I/O rather than MEMFS. A 256 KiB sample selects LZMA2 preset 0 for
compressible input and lossless COPY when recompression would waste CPU or grow
the archive. Scratch is truncated and deleted after success, failure, or cancel.

Still-image routes use `ImageDecoder` in the conversion worker, request one
deterministic RGBA frame, enforce compressed-size, dimensions, pixel-count,
decoded-byte, and expansion-ratio limits before allocating the surface, and
write the encoded output in bounded chunks. Animated PNG/APNG, GIF, WebP, and AVIF inputs
intentionally use only the first frame and show a visible omission warning.
EXIF, ICC, text metadata, and animation are not preserved;
JPEG and BMP composite transparency over white, and JPEG/WebP outputs are lossy
at the disclosed quality.

JPEG XL output is the animation-preserving exception. A separate lazy-loaded,
reproducible libjxl 0.12.0 encoder requests bounded pixel rectangles through
`JxlEncoderAddChunkedFrame`, writes through one 64 KiB output-processor buffer,
and uses lossless effort 1, the fastest libjxl lossless setting. Static PNG,
JPEG, WebP, AVIF, and BMP and complete animated PNG/APNG, GIF, WebP, and AVIF
tracks are supported. The worker decodes and closes one frame at a time and
reuses one RGBA allocation for every animation frame; it never retains a frame
set or complete encoded output. Animation uses a 1/1,000,000 timebase and maps
playback repetitions exactly. The independent validator checks every decoded
frame and timestamp with FFmpeg/Pillow and checks timebase and loop metadata
through the separately built bounded libjxl decoder. EXIF, ICC, text metadata,
source compression choices, frame rectangles, blend, and disposal operations
are not copied; Chromium's decoded 8-bit sRGB/sRGBA pixels are encoded exactly.

AVIF output uses a separate reproducible FFmpeg 8.1.2/libaom 3.13.2 engine and
a project-owned streaming AVIF muxer patch. The muxer writes `ftyp`, `free`, and
`mdat` first, streams compressed AV1 packets directly through the seekable
destination bridge, patches only the bounded `mdat` size, and appends `meta`
and, for animation, `moov`. It never mirrors the completed output in Wasm or
JavaScript. Static jobs load a fixed 80 MiB module; animations load a distinct
88 MiB module, so still conversions do not pay the animation heap cost. One
thread, realtime mode, cpu-used 8, zero lookahead, reduced references, YUV 4:2:0
color at CRF 32, and lossless grayscale alpha are the fastest tested policy that
meets the unchanged visual and process-memory gates. Frames use an exact
microsecond timebase and equivalent repetition semantics. EXIF, ICC, text
metadata, source compression choices, frame rectangles, blend, and disposal
operations are not copied.

PNG, JPEG, WebP, and BMP static sources passed their final three-run Chrome
profiles at 192.9, 219.6, 240.7, and 192.0 MiB worst incremental private memory.
Eight-frame APNG, GIF, and WebP passed at 218.0, 237.5, and 220.9 MiB. The three
animation routes produced the same repeatable 183,123-byte AVIF, preserved exact
250 ms frame durations and infinite looping, and were independently decoded.
The focused transparent finite-loop WebP case additionally preserved all three
frames, exact 100/200/300 ms timing, and alpha through both browser and native
validation. Reads and pixel strips stayed at or below 256 KiB, output writes and
queueing at or below 48,550 bytes, and only one operation was pending.

BMP-to-JPEG-XL bypasses Chromium's high-memory BMP decoder. It reads the file
sequentially in at most 256 KiB chunks, reuses one source row no larger than
32 KiB, normalizes bottom-up or top-down uncompressed 24/32-bit BGR rows into a
single capped RGB plane, and feeds that plane to the same chunked encoder. On
the unchanged 24,883,254-byte 3840×2160 fixture, this cut worst incremental
private memory from a rejected 362.8 MiB to 224.0 MiB and improved conversion
from 0.366-0.597 seconds to 0.318-0.500 seconds with the identical output hash.

PNG/APNG, GIF, and WebP frame-archive routes select Chrome's animation track,
decode and release one composited frame at a time, encode that frame as PNG,
and stream it immediately into a stored ZIP entry. Stored entries avoid a
second compression pass over PNG data. `animation.json` records frame order,
dimensions, timestamps, durations, and repetition count. The certified APNG
case passed 3/3 in 0.165-0.243 seconds at 136.6 MiB worst incremental complete-
Chrome private memory with eight exact native-decoder frame matches.

GIF-to-APNG and animated-WebP-to-APNG keep Chrome's bounded native animation
decoder but use a purpose-built deterministic APNG writer. Each complete frame
is copied as RGBA in at most 256 KiB strips, PNG-Sub filtered, compressed through
one browser-native `CompressionStream` zlib stream, and written immediately as
64 KiB-bounded IDAT/fdAT chunks with one destination operation pending. No PNG
Blob or complete frame set is retained. Both eight-frame 1,024×768 fixtures
preserved all decoded RGBA pixels, exact 250 ms timing, and infinite looping.
GIF completed in 0.373-0.462 seconds at 124.5 MiB worst incremental private
memory; WebP completed in 0.405-0.506 seconds at 123.2 MiB. Both produced the
same repeatable 510,774-byte APNG and SHA-256
`7db18b94b2b92448a3a480829c0d9dd702e0d0bf8232a354285388b3127633e8`.
The largest destination write was 16,400 bytes, the largest pixel strip was
258,111 bytes, and the peak explicit JavaScript image working set was 516,159
bytes before returning to zero at completion.

APNG-to-GIF and animated-WebP-to-GIF use the same bounded native decoder with a
purpose-built deterministic GIF89a writer. It copies RGBA in at most 256 KiB
strips, applies a fixed 255-color RGB332 palette plus binary transparency, and
streams LSB-first GIF LZW subblocks through one pending destination write. The
encoder retains only one composited `VideoFrame`, one pixel strip, a fixed 4 MiB
generation-stamped LZW dictionary, and a 128 KiB staging area; its measured peak
explicit JavaScript image working set is 4,587,775 bytes and returns to zero.
Every eight-frame output preserves equivalent loop playback and exact 250 ms timing,
and independently decoded pixels match the documented quantizer exactly.
APNG completed in 0.340-0.472 seconds at 119.1 MiB worst incremental private
memory; WebP completed in 0.367-0.500 seconds at 132.6 MiB. Both produced the
same repeatable 415,740-byte GIF and SHA-256
`391853553fe9660aa671c805a15e9cdb40a735830e6d2b5acea6e82bca493439` with
at most 11,520-byte writes.
Static-track selection is header-driven rather than forced: PNG passed 3/3 in
0.084-0.148 seconds at 102.8 MiB, and lossy WebP passed in 0.085-0.157 seconds
at 86.2 MiB with repeatable output and 0.978313 RGB SSIM against independent
native decoding. A still frame with no source duration becomes a valid zero-delay
GIF frame; animation frames still require explicit nonzero timing.

Animated PNG/APNG-to-WebP and GIF-to-WebP keep one decoded composited frame and
one browser-encoded lossless VP8L frame at a time. The worker extracts only the
bounded per-frame WebP image chunks and writes them immediately into a streamed
RIFF/VP8X/ANIM/ANMF container; the complete animation is never collected in a
Blob or JavaScript buffer. A final 17-byte positioned write patches the RIFF size
and alpha feature flag through the same random-access destination. APNG passed
3/3 in 0.342-0.445 seconds at 148.5 MiB worst incremental private memory, while
GIF passed in 0.323-0.424 seconds at 156.5 MiB. Both produced the same repeatable
226,756-byte output and SHA-256
`688d9ea27bf0b880fe49bb7ca2e469e0e71b375e618f4cef61ab87b884e71127`;
all eight frames and alpha channels matched independent Pillow/libwebp decoding
at SSIM 1.0. Reads stayed at 262,144 bytes, writes at 28,726 bytes, and the peak
explicit JavaScript image working set was 28,726 bytes before returning to zero.
Canvas quality 0.90 and 0.99 were rejected at 0.621542 and 0.654308 SSIM; quality
1 is the fastest tested native setting that meets the unchanged 0.90 threshold.

ICO output uses those same bounded decoders, scales proportionally only when an
edge exceeds 256 pixels, and writes a standards-compliant one-entry icon header
followed by an incrementally copied PNG payload. It preserves alpha but does not
claim alternate icon sizes, animation, or metadata that the source cannot carry
through this bounded profile. Stable Chrome does not expose ICO, SVG, or
HEIC/HEIF through worker `ImageDecoder`; unsupported browser-native inputs are
not advertised.

SVG-to-PNG therefore uses the pinned `@resvg/resvg-wasm` 2.6.2 engine with
system fonts disabled. The accepted self-contained subset covers vector
geometry, direct presentation attributes, local gradients and clipping, and at
most one explicitly bounded mask plus one singly applied filter chain of up to
eight Gaussian-blur, offset, flood, composite, merge, or blend primitives.
Inputs are capped at 4 MiB, 10,000 lexical elements, 8,192 pixels per edge, and
8 megapixels; filters and masks use a stricter 6-megapixel budget and must name
explicit in-raster `userSpaceOnUse` regions. Text/fonts, CSS, animation,
links/external resources, scripts, event handlers, and `use` expansion fail
before renderer initialization. Those exclusions avoid device-dependent fonts,
unbounded cascade/instance expansion, nondeterministic timelines, and network or
execution paths. A 3,000×2,000 effects fixture with 6,719 elements, one mask,
and seven filter primitives passed three production-Chrome runs at 182.762 MiB
worst incremental private memory and 0.990103 SSIM against an independent
reference. Exact supported/excluded behavior is recorded in
`evidence/svg-safety-fidelity-matrix-2026-09-05.json`.

TIFF-to-PNG uses a separate reproducible libtiff/libpng/zlib/libjpeg-turbo Wasm
engine because Chrome does not decode TIFF in a worker. It reads at most 256 KiB
at a time, decodes strip or tile blocks into one bounded raster stripe, and
writes PNG chunks of at most 64 KiB with one pending destination operation. The
heap is fixed at 40 MiB; decoded blocks and assembled tile stripes are capped at
4 MiB. Contiguous or separated-planar 8- or 16-bit grayscale, RGB, and RGBA are
accepted, as are 8-bit palette images, orientations 1 through 8, and none,
PackBits, LZW, Deflate, or baseline JPEG compression. Separated planes are
interleaved one scanline or bounded tile stripe at a time. Orientations are
applied with bounded stripes. TIFF-to-PNG converts the first page with a
visible omission warning; TIFF-to-ZIP scans at most 1,000 directories once and
streams each decoded page immediately into an ordered PNG archive.

JPEG-XL-to-PNG and JPEG-XL-to-ZIP use a separate reproducible libjxl/libpng Wasm engine because
Chromium does not expose JPEG XL through worker `ImageDecoder`. It retains at
most a 1 MiB compressed-input window, decodes within a fixed 112 MiB heap and
102 MiB tracked allocation ceiling, and writes one bounded PNG/ZIP chunk at a time.
Integer grayscale, grayscale-alpha, RGB, and RGBA through 16 bits are supported;
orientation and target ICC are applied, associated alpha is unpremultiplied,
and the still route converts only the first rendered frame with a visible warning.
The animation route decodes and releases one displayed coalesced frame at a time,
streams it directly into ZIP, and records exact timebase, duration, timecode, and
loop metadata without retaining the complete frame set or completed archive.
Floating-point samples and independent preservation of EXIF, XMP, thumbnails,
preview images, text boxes, and non-alpha extra channels are excluded.

Animated-AVIF-to-ZIP uses a separate reproducible libavif/libaom/FFmpeg/libpng
Wasm engine instead of Chromium `ImageDecoder`, whose certified first-frame RGB
SSIM did not meet the unchanged 0.97 threshold. The fixed 40 MiB engine reads
at most 256 KiB, decodes and releases one capped RGB/RGBA frame at a time,
converts YUV with pinned bicubic libswscale, and writes level-1 PNG chunks of at
most 64 KiB directly into stored ZIP entries with one pending destination
operation. `animation.json` records exact timebase positions, durations,
dimensions, sample depth, channels, decoded sizes, and repetition count. The
profile accepts animation tracks only; still-item-only AVIF and crop, rotation,
or mirror transforms are rejected, while EXIF and XMP are not copied.

Subtitle and structured-data engines are incremental UTF-8 parsers with a
1 MiB cue/record/line ceiling. SRT, WebVTT, ASS, and TTML routes validate timing
and emit real destination syntax. ASS output is written directly with a
deterministic default style, nearest-centisecond timing, preserved multiline
text, voice labels, and basic italic/bold/underline markup; excluded WebVTT
metadata, cue identifiers, positioning, regions, and CSS are disclosed. TTML
rejects DTDs and custom entities, accepts
clock/second/millisecond time expressions, and maps only basic italic, bold,
underline, and line-break styling. CSV/TSV quoting is parsed across chunk
boundaries. JSON-array ↔ NDJSON validates each bounded value and writes its
original JSON text. This preserves numeric precision and spelling, string
escapes, and member order (including duplicate names); it does not change how
a downstream reader interprets those features. Only framing and line breaks
are changed. See [RFC 8259 on JSON numbers](https://www.rfc-editor.org/rfc/rfc8259.html#section-6).
Direct CSV/TSV-to-JSON writes one valid top-level array while retaining
delimited values as strings. JSON/NDJSON-to-CSV/TSV requires object rows,
fixes columns from the first object, and retains exact numeric text, including
in compact nested JSON cells. Missing and null fields are empty; later extra
keys are reported and ignored. Duplicate top-level names are rejected because
a table cannot represent both values in one column. Spreadsheet import may
still round or reinterpret numbers. XML-to-NDJSON uses a strict
incremental XML 1.0 tokenizer and emits ordered document, declaration, element,
text, CDATA, comment, and processing-instruction events. It preserves qualified
names and namespace declarations lexically, rejects DTDs and custom/external
entities, and never creates a DOM. Column-shape and XML normalization limits are
disclosed.

XML tokens drain lazily within each decoded input chunk, with at most one
awaited output write. The [matched Chrome worker comparison](evidence/2026-12-11T23-22-00-478Z-xml-token-batches-browser.json)
reduced median times by 12.7% for many short events and 10.3% for long
Unicode/entity fields while producing byte-identical output. The separate
[134 MB production scale control](evidence/2026-12-11T23-25-59-387Z-xml-token-batches-scale.json)
verified the full output and peaked at 122.164 MiB over the clean browser
baseline. The scale run was not a before/after benchmark.

Document routes are deliberately semantic rather than extension renames. TXT
to DOCX converts each source line to one Word paragraph, preserves empty lines,
spaces, Unicode, and tabs, and incrementally writes a valid three-part OOXML
package through browser-native streaming DEFLATE. It retains neither the
completed XML nor ZIP package and explicitly discloses that plain text cannot
provide styles, headings, links, tables, layout, language, media, or document
metadata. TXT-to-ODT follows the ODF 1.3 package rules: the exact mimetype is
the first stored local entry with no extra field, while the manifest and
content XML stream through bounded raw DEFLATE. Explicit OpenDocument space and
tab elements preserve whitespace that an ODF consumer would otherwise
normalize. TXT is also escaped into a complete preformatted HTML document.
TXT-to-EPUB follows EPUB 3.3 OCF packaging rules: the exact
`application/epub+zip` mimetype is the first stored entry with no data
descriptor or extra field. Container metadata, package metadata, one required
navigation document, and one reflowable XHTML spine document then stream
through bounded raw DEFLATE. Text is escaped incrementally into a preformatted
block, with carriage returns represented explicitly so XML parsing preserves
the original line endings. No complete text, XHTML document, or EPUB output is
retained in memory. A 16 MiB bounded Web Crypto hash chain derives a stable UUIDv8
from the complete local source so each publication has a persistent identifier
without a second input pass.
Markdown renders a bounded documented subset and escapes raw HTML. The same
single-pass parser can write safe HTML or one semantic XHTML spine document in
a valid EPUB 3.3 package while preserving headings, paragraphs, lists,
blockquotes, rules, fenced code, safe links, emphasis, strong text, and inline
code. A fixed 256 KiB render batch removes per-token destination transitions;
EPUB compression still permits only one 16 KiB destination operation, and a
bounded same-pass hash derives its content-based UUIDv8. Neither route retains
the completed HTML, XHTML, or EPUB. YAML front matter, tables, footnotes, task
lists, definition lists, raw HTML execution, inferred cover art, and publication
metadata are explicitly unsupported. HTML-to-TXT tokenizes the input,
decodes the supported entities, retains visible block/list/table text, and
removes scripts, styles, templates, metadata, layout, images, SVG/canvas, and
form controls. DOCX-to-TXT validates the complete ZIP package, content-type and
root-relationship metadata, then incrementally parses only the main
WordprocessingML document. It preserves paragraph order, tabs, breaks, Unicode,
and accepted tracked insertions while excluding tracked deletions. Formatting,
images, drawings, fields, comments, headers, footers, notes, hyperlinks, styles,
page layout, and table structure are explicitly disclosed as not representable
in plain text. Macro packages, unsafe paths, encryption, ZIP64, archive bombs,
DTDs, custom/external entities, oversized metadata, and malformed XML are
rejected. Unsupported Markdown extensions and HTML named entities produce clear
limitations or errors rather than silently invoking a server converter.

EPUB-to-TXT validates the required uncompressed first `mimetype` entry,
`META-INF/container.xml`, the OPF package manifest and linear spine, then
streams one XHTML reading-order resource at a time. Its strict incremental XML
tokenizer uses a compacted 256 KiB window rather than retaining a new remainder
string after every tag. Visible headings, paragraphs, lists, table cells, and
Unicode text are retained. Encrypted/obfuscated resources, unsafe references,
malformed XML, DTDs, external entities, and unsupported spine media types are
rejected; non-linear content and non-text presentation are explicitly omitted.

XLSX-to-CSV validates the OOXML content types, root relationship, workbook,
workbook relationships, and selected worksheet before emitting CSV. It parses
only the first visible worksheet and streams coordinate-aware rows directly to
one reusable 256 KiB output buffer; it never materializes the workbook or CSV
as a whole. Empty row/column gaps, numbers, Booleans, errors, inline strings,
Unicode, and bounded rich shared strings are retained. Stored formula results
are used without recalculation. Other sheets, styles, number-format rendering,
drawings, comments, hyperlinks, images, and print layout are disclosed as
omitted. Macro packages, unsafe references, encryption, ZIP64, archive bombs,
DTDs, custom entities, non-UTF-8 XML, and malformed package structures are
rejected.

PPTX-to-TXT validates the OOXML content types, root relationship, presentation,
presentation relationships, and every declared slide before extracting text.
It follows declared slide order, opens only one slide stream at a time, and
writes DrawingML runs through one reusable 256 KiB buffer. Paragraphs, tabs,
line breaks, Unicode, table-cell text, and hidden-slide text are retained;
the existing disclosure uses the slide-list visibility hint. Themes, fonts,
styling, positions, layouts, transitions, animations, charts, diagrams,
equations, images, media, hyperlinks, comments, speaker notes, masters, and
embedded objects are omitted. Macro packages, unsafe references, encryption,
ZIP64, archive bombs, DTDs, custom entities, non-UTF-8 XML, and malformed
package structures are rejected.

The published extractor assumes the DrawingML prefix is declared on the
slide root; scoped aliases/rebindings and the actual
[slide visibility attribute](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.presentation.slide.show?view=openxml-3.0.1)
are known limitations. An unwired candidate resolves
[XML namespace scope](https://www.w3.org/TR/xml-names/) and recognizes native
hidden slides. Its reuse of depth-bounded frames and batching of up to 16
short fragments (fewer than 8,192 UTF-16 code units) retain the original
256 KiB write cap. It is not part of the public worker: one full headless
session passed, but fresh-session cleanup exceeded the unchanged limit.
See the PPTX entries in `TESTED.md` and `REMAINING_WORK.md`.
The production worker reports the actual bridge worker count and fixed shared
buffer allocation for file-handle output. Current Chrome diagnostics also
found cleanup retention on the existing extractor for both async OPFS and a
real file handle backed by a test OPFS directory; byte-exact output and a
sub-250 MiB conversion peak do not establish repeatable cleanup.

The OpenDocument routes require the exact uncompressed first `mimetype` entry,
validate the package manifest and root media type, and stream `content.xml`
through the same strict bounded XML tokenizer. ODT-to-TXT retains body paragraph,
heading, explicit-space, tab, line-break, Unicode, and table-cell text while
excluding annotations and tracked-change definitions. ODS-to-CSV emits only the
first visible sheet, expands bounded repeated rows and cells, and preserves
strings, numbers, Booleans, dates, times, and cached formula values without
recalculating formulas or rendering styles. ODP-to-TXT follows declared page
order, includes disclosed hidden-page text, and excludes notes and annotations.
All three reject encryption, macros/scripts, unsafe paths, ZIP64, archive bombs,
DTDs, custom entities, non-UTF-8 XML, and malformed package structures.

## Deliberately unsupported routes

Absence from the registry means unsupported; the app does not guess a route.
PDF is excluded by product scope. Unsupported 7Z codecs and additional
legacy/proprietary media codecs are not published because this build does not
yet contain a bounded, auditable browser engine and independent large-fixture
evidence for them. Unsupported office and ebook files are not
flattened to plain text and called converted. ZIP64 and files requiring an
individual ZIP entry or completed ZIP above 4 GiB are rejected instead of
silently wrapping or truncating sizes.

HEIF/HEIC is an explicit, evidence-backed exclusion rather than an unaudited
omission. Production Chrome 152 reports `false` for HEIC, HEIF, and both
sequence MIME types through `ImageDecoder`, although its `VideoDecoder` reports
HEVC `hvc1` and `hev1` configurations on this machine. Pinned libheif 1.23.3
therefore offers a plausible conditional container-parser plus browser-codec
design, but upstream marks that backend experimental, its stock Emscripten
script enables a growing heap, and the project has neither the required narrow
fixed-memory wrapper/security acceptance suite nor documented HEVC still-image
patent clearance. No route is published on that incomplete basis. Exact source,
security, copy-topology, licensing, probe, and revisit evidence is in
`evidence/heif-heic-feasibility-2026-09-05.json`; this is a conservative product
distribution decision, not legal advice.

Camera RAW is also an explicit audited exclusion. Production Chrome 152 reports
no native `ImageDecoder` support for representative DNG, CR2, NEF, or ARW MIME
types. LibRaw 0.22.2 can read through a custom seekable datastream, so a bounded
prototype is possible, but its stock limits permit multi-gigabyte allocations,
its processing retains a complete image surface, and upstream explicitly calls
its dcraw-derived converter basic and outside production-quality rendering.
The audited LibRaw-Wasm 1.6.0 wrapper is not suitable as-is: it starts with a
256 MiB growing heap, copies the complete input into Wasm, calls the full-memory
output helper, and copies the complete result back to JavaScript. RawSpeed is
fast and continuously fuzzed but intentionally supplies only first-stage sensor
data, not most metadata, color/white-balance correction, demosaicing, or a
viewable image. No RAW route is published until a fixed-memory, bounded-reader,
incremental-writer, production-quality pipeline passes per-camera fidelity,
adversarial, cleanup, cross-browser, and complete-process memory gates. Exact
versions, source findings, Chrome results, and revisit conditions are in
`evidence/camera-raw-feasibility-2026-09-05.json`.

The same rule applies to codec/container combinations. A listed container name
does not imply every codec can be copied into it. The planner exposes only the
exact source/destination profiles in the registry, and each profile lists its
stream exclusions, metadata losses, browser requirements, CPU class, memory
class, largest tested input, and automated-test state.

## Privacy, security, and offline behavior

- no upload, filename, extracted-text, analytics, advertising, or file-content
  telemetry
- CSP limits scripts, workers, connections, forms, frames, and objects to the
  application origin
- COOP, COEP, CORP, Origin-Agent-Cluster, nosniff, no-referrer, and restricted
  Permissions-Policy headers
- network Playwright test fails if a conversion emits a non-GET request,
  cross-origin request, filename, or fixture content
- service worker eagerly caches only the lightweight same-origin app shell;
  conversion engines are cached lazily on first use, avoiding a 50+ MiB install stall
- in the production build, runtime cache keys must match an exact same-origin
  static path. The build generates the list from client assets and engines.
  Query strings and fragments aren't cache keys. Local test navigations,
  local SVG qualification assets and the standalone validator bypass caching.
- selected files and converted outputs are browser File API objects and never
  pass through `fetch`, Cache Storage, or a service worker
- after an engine's first online conversion, the installed app shell and that
  engine perform the same conversion offline

The host rejects non-read methods without processing request bodies.
On pages it controls, the service worker additionally rejects writes,
foreign requests, query-bearing application fetches and unlisted paths
before network access. It never reads a rejected body. This protection
does not cover a page before service worker control, browser-internal
traffic or requests outside its scope. The app still needs its own
privacy checks. Two [previously denied POSTs](evidence/2026-12-21T08-36-47-340Z-mkv-mp4-picker.json)
were recorded only as URL digests. Their source and contents are unknown.

The [listener test](evidence/2026-12-21T09-05-44-737Z-media-egress.json) uses synthetic requests
without selected files and a listener that accepts POSTs. The counts
increase before service worker control, then stay unchanged for nine
blocked fetches and a beacon. This is independent of Playwright routing.
The same run verifies real media conversion after stopping the server.
The [private picker](evidence/2026-12-21T09-09-35-151Z-mp4-picker-privacy.json) checks the page's own
requests as well as the network and cache. Replay these results without
creating media: `node --test tests/media-chapter-evidence.test.mjs`.

The direct-save route requires a secure context and the File System Access API.
Current Chrome, Edge, Brave, and Opera are the primary targets. Missing features
produce a visible limited-browser state; there is no full-memory or server-side
fallback.

The 2026-11-07 installed Brave 157.1.99.55 and Opera GX 138.0.6044.65 refresh
passed eight representative format families in separate fresh headless profiles,
with normal browser services left enabled. Each produced ten independently
validated outputs, including an OPFS-backed direct file handle and recovery;
unsafe archive and write failures left no partial output. Whole-process-tree
peaks were 166.02 and 185.86 MiB above clean blank baselines. Neither run changed
the 250 MiB peak or 96 MiB cleanup gates. Video was packet-preserving remux;
WAV-to-FLAC was genuine lossless audio encoding with exact decoded PCM. See
`evidence/2026-11-07-installed-brave-opera-compatibility.json`. This is small-file
headless evidence, not native-picker, headed, regular Opera, latest vendor release,
or multi-gigabyte stress certification.

The 2026-09-19 installed-browser refresh ran genuine structured-data,
document, archive, image, and media conversions in Chrome 153.0.8010.48,
Edge 153.0.4234.32, Brave 1.95.104, and Opera GX 135.0.5973.153. All four
also passed the production selected-destination writer through a test-only
picker adapter, unsafe-archive rejection/cleanup, and same-origin GET-only
privacy checks. Chrome, Edge, and Brave ran headed with completed-state
screenshots reviewed; Opera GX passed only in isolated headless mode because
its singleton GUI cannot be safely automated alongside the user's session.
Standard Opera 136 was not installed and is not claimed. At that refresh Brave
completed direct-file output but did not expose the folder picker. That earlier
matrix did not measure complete process-tree memory; multi-gigabyte stress
evidence remains Chrome-only. See
`evidence/browser-compatibility-matrix-2026-09-19.json` for exact versions,
hashes, validators, SSIM, timings, privacy observations, and limitations. The
earlier baseline remains in
`evidence/browser-compatibility-matrix-2026-09-07.json`. After compacting a
future compatibility run, `npm run cleanup:browser-compatibility` removes only
its known repository-local screenshots, raw reports, browser-test report, and
temporary files; it refuses unexpected report files.

## Reproducible Wasm builds

CI checks each freshly rebuilt native engine tree against the checked-out Git
commit, including every license, manifest, wrapper and Wasm file. Unexpected,
missing, symbolic-link or byte-different files fail even when a plain `git diff` would
be empty. SVG is verified separately as an isolated pinned npm package copy;
that does not satisfy source compilation or qualify SVG rasterization.
`node scripts/verify-engine-artifacts.mjs <HEAD-commit> all published` is a
read-only inventory/byte check, not a rebuild. See
`evidence/2026-11-07-engine-artifact-tree-local.json` for the measured inventory
and `evidence/2026-11-07-engine-artifact-tree-hosted.json` for the targeted hosted
BZIP2 source-build and SVG package-copy checks.

Pinned inputs:

- FFmpeg 8.1.2 official source archive, SHA-256
  `464beb5e7bf0c311e68b45ae2f04e9cc2af88851abb4082231742a74d97b524c`
- OpenCORE AMR 0.1.6 source archive, SHA-256
  `483eb4061088e2b34b358e47540b5d495a96cd468e361050fae615b1809dc4a1`
- LAME 4.0 official source archive, SHA-256
  `3df5124d5ad3a98312ffd7ba6a9b36230e4f8a3e66d3ce0f425e336c32d216eb`
- libopus 1.6.1 official source archive, SHA-256
  `6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1`
- libogg 1.3.6 official source archive, SHA-256
  `5c8253428e181840cd20d41f3ca16557a9cc04bad4a3d04cce84808677fa1061`
- libvorbis 1.3.7 official source archive, SHA-256
  `b33cc4934322bcbf6efcbacf49e3ca01aadbea4114ec9589d1b1e9d20f72954b`
- libtheora 1.2.0 official source archive, SHA-256
  `279327339903b544c28a92aeada7d0dcfd0397b59c2f368cc698ac56f515906e`
- libvpx 1.16.0 official source archive, SHA-256
  `7a479a3c66b9f5d5542a4c6a1b7d3768a983b1e5c14c60a9396edc9b649e015c`
- bzip2 1.0.8 official source archive, SHA-256
  `ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269`
- XZ Utils 5.8.3 official source archive, SHA-256
  `fff1ffcf2b0da84d308a14de513a1aa23d4e9aa3464d17e64b9714bfdd0bbfb6`
- libarchive 3.8.9 official source archive, SHA-256
  `888c934f9d95648ecb9163dc8e23ab80a476ecb81a8f1154704a227b5b676dde`
- libjxl 0.12.0 commit
  `a7a9c787341cf703dede03c2009fa460cae5e5df`, with pinned Brotli, Highway,
  skcms, libpng 1.6.58, and zlib 1.3.2 inputs recorded in its manifest
- libavif 1.4.1 commit
  `6543b22b5bc706c53f038a16fe515f921556d9b3`, libaom 3.13.2 commit
  `ad44980d7f3c7a2605c25d51ea96946949000841`, and pinned FFmpeg 8.1.2,
  libpng 1.6.58, and zlib 1.3.2 inputs recorded in its manifest
- `emscripten/emsdk:6.0.4-x64` image digest
  `sha256:8b2291b45733cd26142d2ff21252d06b851f2e15ed8963143b5406850dbb7a3b`
- Emscripten SDK 6.0.4 no-Docker installer revision
  `224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f`

The supported no-Docker comparisons run on Linux as fail-independent CI matrix
entries. After the workflow installs and activates the pinned SDK, the exact
commands are:

```bash
source work/emsdk/emsdk_env.sh
bash media/ffmpeg/reproduce-nondocker.sh
bash compression/bzip2/reproduce-nondocker.sh
bash compression/xz/reproduce-nondocker.sh full
bash compression/xz/reproduce-nondocker.sh decoder
bash compression/libarchive7z/reproduce-nondocker.sh
bash images/libtiff/reproduce-nondocker.sh
bash images/libjxl/reproduce-nondocker.sh decoder
bash images/libjxl/reproduce-nondocker.sh encoder
bash images/libavif/reproduce-nondocker.sh decoder
bash images/libavif/reproduce-nondocker.sh encoder
```

Each recipe verifies every archive/revision, rebuilds into repository-local
`work/`, compares the complete published directory byte-for-byte, and removes
scratch/output data on success or failure. FFmpeg run
[`33242017745`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33242017745)
passed in 557 seconds. The fail-independent all-engine run
[`33297796443`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33297796443)
proved SVG, FFmpeg, BZIP2, both XZ variants, 7Z, both JPEG XL variants, and the
AVIF decoder exactly; TIFF passed its targeted transient-download rerun
[`33298467168`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33298467168).
The clean AVIF encoder bytes were separately browser-certified, published, and
reproduced exactly by run
[`33311548748`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33311548748)
after diagnosing the former persistent BuildKit cache as non-reproducible
provenance. No Docker command is part of any supported comparison. The
authoritative job IDs, hashes, diagnosis, profile evidence, and cleanup result
are in `evidence/non-docker-all-engine-repro-2026-08-30.json`; the earlier
FFmpeg-specific source audit remains in
`evidence/non-docker-ffmpeg-repro-audit-2026-08-29.json`.

Build the default application locally:

```powershell
npm ci
npm run build
node scripts/audit-release-wasm-memory.mjs
node scripts/verify-svg-package-mode.mjs release
```

The release CI job checks the actual `dist/client` WebAssembly binaries against
the reviewed file inventory and each module's initial and maximum linear-memory
pages, including whether the memory is imported and shared. A missing, malformed,
unbounded, changed, or extra standalone module fails the audit. This static
check does not measure Chromium process memory, JavaScript allocations, or
WebAssembly embedded in other asset formats, and does not qualify a route.

The default client package omits the unqualified browser SVG engine and its
manifest. Both URLs are denied before static asset lookup, including on
localhost, and the service worker will not replay or cache them. This does
not remove ordinary SVG assets such as the site icon.

For a local SVG qualification session only, build with
`WITHIN_LOCAL_SVG_QUALIFICATION=1` (in PowerShell, set
`$env:WITHIN_LOCAL_SVG_QUALIFICATION = "1"` for the build). This keeps the
pinned package-copy fixture in the generated client directory. The host only
delivers its two exact URLs on loopback and uses `Cache-Control: no-store`.
Use the existing `?test=1` qualification UI; this is not source reproduction or
public SVG support. Clear the flag and rebuild before packaging a release.
`npm run build:svg` reproduces the pinned local package copy if needed.
Run `npx playwright test tests/browser/image-conversions.spec.ts` with the
flag set for the image qualification suite. Run
`npx playwright test tests/browser/svg-publication-gate.spec.ts` with it
unset to exercise the default release; these checks use different packages.

All 11 published engine directories now have executable exact clean no-Docker
reproduction. Legacy container recipes remain only as historical build
documentation and are not required by CI. Exact configure switches and
Emscripten flags are in `media/ffmpeg/`,
`compression/bzip2/`, `compression/xz/`, `compression/libarchive7z/`, and
`images/libtiff/`, `images/libjxl/`, or `images/libavif/`.
Generated settings are recorded in the corresponding
machine-readable manifests under `public/engines/`.

## Validation and memory results

The unmodified project-root fixture:

- path: `test.mkv`
- bytes: 2,958,573,265
- SHA-256:
  `31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34`
- duration: 12,340.096 seconds
- streams: HEVC Main 1920×804, HE-AAC 48 kHz 5.1 Hindi, English SRT,
  attached PNG 250×140
- chapters: none

The deterministic complex remux fixture is 780,989 bytes with SHA-256
`33d7ac90faed1d7598a5226bb0eae98892e4b4914080915b4902b7acf1f7f65f`.

Chrome was launched as a clean process tree for every retained report. The acceptance
formula is exactly:

```text
incrementalPrivateMiB =
  peak private memory of the complete Chrome process tree during conversion
  - stable private memory of the same clean Chrome instance on about:blank
```

Results for the individual builds tested (not all from the current build).
The lossless MKV → MP4 rows below describe **withdrawn builds**. Passing
one file or matching packet bytes did not establish correct timestamps
and repeatable memory use. [Current release decision](RELEASE_BLOCKERS.md).

| Profile                                            |    Runs/session |           Source |           Output | Worst incremental private memory | Peak Wasm |             Cleanup delta range |
| -------------------------------------------------- | --------------: | ---------------: | ---------------: | -------------------------------: | --------: | ------------------------------: |
| MKV to WAV, 256 KiB direct coalescer               |               1 |  2,958,573,265 B |  7,107,834,734 B |                        186.7 MiB |    32 MiB |                         9.0 MiB |
| MP3 to WAV, 256 KiB direct coalescer               |               3 |     50,401,224 B |    201,600,128 B |                        191.9 MiB |    32 MiB |                    8.5-32.0 MiB |
| MKV → MP4, 512 KiB staged final copy (Chrome 153)  |               3 |  2,958,573,265 B |  2,962,151,522 B |                        207.1 MiB |  50.4 MiB |                    −2.4–3.9 MiB |
| MKV → MP4, 1 MiB shared direct writer (Chrome 152) |               3 |  2,958,573,265 B |  2,962,151,538 B |                        249.2 MiB |  44.4 MiB |                 −22.7–−13.7 MiB |
| MKV → M4A, AAC timing corrected (Chrome 159)       |           3 + 1 |  2,958,573,265 B |    249,428,010 B |                      187.355 MiB |    32 MiB |              −13.160–28.512 MiB |
| MKV → M4A, prior build without AAC timing edit     |               3 |  2,958,573,265 B |    249,427,974 B |                        164.7 MiB |    32 MiB |                    −1.1–0.9 MiB |
| MP4 → M4A                                          |               3 |  2,964,855,971 B |    249,427,976 B |                        203.3 MiB |  73.8 MiB |                   −4.0–−0.6 MiB |
| MKV → WAV                                          |               3 |  2,958,573,265 B |  7,107,834,734 B |                        178.0 MiB |    32 MiB |                   −7.2–−4.3 MiB |
| MP4 → WAV                                          |               3 |  2,964,855,971 B |  7,107,834,950 B |                        224.1 MiB |  73.8 MiB |                   −8.1–−4.8 MiB |
| MKV → MPEG-4 MP4                                   |               3 |  2,958,573,265 B |  3,086,358,463 B |                        211.3 MiB |  89.6 MiB |                    −1.0–7.1 MiB |
| MKV → WebM                                         |               3 |  2,958,573,265 B |    921,524,214 B |                        208.8 MiB |    80 MiB |                     0.7–6.0 MiB |
| MKV → VP9 WebM                                     |               3 |    181,825,549 B |     65,122,757 B |                        244.9 MiB |    88 MiB |                    7.2–17.8 MiB |
| MP4 → VP8 WebM                                     |               3 |    147,136,619 B |      5,105,363 B |                        226.9 MiB |    64 MiB |                   11.4–14.3 MiB |
| MP4 → VP9 WebM                                     |               3 |    147,136,625 B |      4,143,084 B |                        237.1 MiB |    64 MiB |                    7.4–14.5 MiB |
| MKV → MP4 scale (6 GiB)                            | 1 clean session |  6,443,020,778 B |  6,448,220,966 B |                        194.8 MiB |    40 MiB |                         6.1 MiB |
| MKV → MP4 scale (10 GiB)                           | 1 clean session | 10,737,988,703 B | 10,746,764,442 B |                        210.3 MiB |    40 MiB |                       −14.4 MiB |
| MOV → MP4                                          |               3 |    149,251,969 B |    149,087,892 B |                        168.2 MiB |    40 MiB |                   13.1–17.4 MiB |
| MOV → M4A                                          |               3 |    149,251,969 B |     14,557,639 B |                        164.5 MiB |    32 MiB |                    7.2–15.3 MiB |
| MOV → WAV                                          |               3 |    149,251,969 B |    414,733,404 B |                        195.3 MiB |    32 MiB |                    2.8–36.0 MiB |
| MOV → VP8 WebM                                     |               3 |    147,136,647 B |      5,100,809 B |                        244.4 MiB |    48 MiB |                   15.5–44.6 MiB |
| MOV → VP9 WebM                                     |               3 |    147,136,647 B |      4,126,570 B |                        236.8 MiB |    64 MiB |                   11.5–13.0 MiB |
| 3GP → MP4                                          |               3 |    167,130,850 B |    167,156,758 B |                        209.6 MiB |    32 MiB |                    9.4–28.4 MiB |
| 3GP → M4A                                          |               3 |    167,130,850 B |     11,539,835 B |                        204.8 MiB |    32 MiB |                   26.0–27.1 MiB |
| 3GP → WAV                                          |               3 |    167,130,850 B |     69,130,350 B |                        193.7 MiB |    32 MiB |                   11.6–34.6 MiB |
| MPEG-TS → MP4                                      |               3 |    175,444,796 B |    167,139,361 B |                        215.6 MiB |    56 MiB |                   11.5–26.0 MiB |
| MPEG-TS → M4A                                      |               3 |    175,444,796 B |     11,455,964 B |                        220.2 MiB |    56 MiB |                   32.9–42.4 MiB |
| MPEG-TS → WAV                                      |               3 |    175,444,796 B |     68,776,014 B |                        243.7 MiB |    56 MiB |                    8.9–37.5 MiB |
| FLV → MP4                                          |               3 |    167,517,193 B |    167,091,007 B |                        193.1 MiB |    32 MiB |                   17.2–29.8 MiB |
| FLV → M4A                                          |               3 |    167,517,193 B |     11,456,012 B |                        213.2 MiB |    32 MiB |                   20.3–27.2 MiB |
| FLV → WAV                                          |               3 |    167,517,193 B |     68,776,058 B |                        192.4 MiB |    32 MiB |                   13.0–29.0 MiB |
| AVI → MP4                                          |               3 |    230,929,466 B |    229,960,974 B |                        199.4 MiB |    32 MiB |                   13.3–29.1 MiB |
| AVI → WAV                                          |               3 |    230,929,466 B |     68,954,218 B |                        225.1 MiB |    32 MiB |                   15.1–40.0 MiB |
| OGV → WebM                                         |               3 |    137,778,644 B |     61,043,196 B |                        199.4 MiB |    32 MiB |                     1.2–6.8 MiB |
| OGV → VP9 WebM                                     |               3 |    137,635,308 B |     67,478,525 B |                        224.1 MiB |    64 MiB |                     1.7–4.9 MiB |
| OGV → WAV                                          |               3 |    137,635,308 B |     74,880,078 B |                        204.9 MiB |    32 MiB |                   12.4–31.6 MiB |
| M2V → MPEG-4 MP4                                   |               3 |    136,166,136 B |    124,300,753 B |                        177.1 MiB |    32 MiB |                     1.1–8.3 MiB |
| M2V → VP8 WebM                                     |               3 |    136,166,136 B |     37,835,173 B |                        163.9 MiB |    32 MiB |                     2.6–6.8 MiB |
| M2V → VP9 WebM                                     |               3 |    136,166,136 B |     44,351,703 B |                        223.4 MiB |    56 MiB |                    −4.4–1.3 MiB |
| M2V → MPEG-TS                                      |               3 |    136,166,136 B |    142,319,760 B |                        202.0 MiB |    32 MiB |                  cleanup passed |
| MKV → M2V                                          |               3 |    136,294,704 B |    136,166,136 B |                        207.8 MiB |    32 MiB |                  cleanup passed |
| MP4 → M2V                                          |               3 |    136,284,917 B |    136,166,136 B |                        210.8 MiB |    32 MiB |                  cleanup passed |
| MOV → M2V                                          |               3 |    136,284,843 B |    136,166,136 B |                        210.4 MiB |    32 MiB |                  cleanup passed |
| AVI → M2V                                          |               3 |    136,465,056 B |    136,166,136 B |                        206.2 MiB |    32 MiB |                  cleanup passed |
| MPEG-TS → M2V                                      |               3 |    142,273,136 B |    136,166,136 B |                        198.6 MiB |    32 MiB |                  cleanup passed |
| M4V → MP4                                          |               3 |    179,609,473 B |    179,625,924 B |                        234.2 MiB |    32 MiB |                  cleanup passed |
| MKV → M4V                                          |               3 |    180,576,319 B |    179,609,473 B |                        211.5 MiB |    32 MiB |                  cleanup passed |
| MP4 → M4V                                          |               3 |    179,625,218 B |    179,609,473 B |                        195.4 MiB |    32 MiB |                  cleanup passed |
| MOV → M4V                                          |               3 |    179,625,169 B |    179,609,473 B |                        198.9 MiB |    32 MiB |                  cleanup passed |
| AVI → M4V                                          |               3 |    179,650,578 B |    179,609,473 B |                        201.9 MiB |    32 MiB |                  cleanup passed |
| 3GP → M4V                                          |               3 |    173,294,378 B |    172,535,850 B |                        186.5 MiB |    32 MiB |     repeats + recovery passed |
| H.264 → MP4, reconstructed clock (Chrome 159)       |               3 |    145,801,019 B |    145,812,361 B |                      212.441 MiB |  76.1 MiB |               −8.141–−1.586 MiB |
| H.264 → VP8 WebM (24 fps, Chrome 159)              |               3 |    145,801,019 B |      4,928,436 B |                      139.375 MiB |    32 MiB |              −16.102–−2.340 MiB |
| H.264 → VP9 WebM (24 fps, Chrome 159)              |               3 |    145,801,019 B |      3,382,922 B |                      186.645 MiB |    32 MiB |              +48.453–64.816 MiB |
| MKV → H.264                                        |               3 |    146,855,294 B |    145,801,019 B |                        207.2 MiB |    32 MiB |                  cleanup passed |
| MP4 → H.264                                        |               3 |    146,854,557 B |    145,801,019 B |                        213.8 MiB |    32 MiB |                  cleanup passed |
| MOV → H.264                                        |               3 |    146,854,612 B |    145,801,019 B |                        208.3 MiB |    32 MiB |                  cleanup passed |
| 3GP → H.264                                        |               3 |    146,854,456 B |    145,801,019 B |                        212.8 MiB |    32 MiB |                  cleanup passed |
| MPEG-TS → H.264                                    |               3 |    150,441,548 B |    145,810,379 B |                        211.5 MiB |    32 MiB |                  cleanup passed |
| FLV → H.264                                        |               3 |    146,903,486 B |    145,801,019 B |                        209.1 MiB |    32 MiB |                  cleanup passed |
| MKV → AAC                                          |               3 |    146,855,294 B |      1,037,649 B |                        179.9 MiB |    32 MiB |                  cleanup passed |
| MP4 → AAC                                          |               3 |    146,854,557 B |      1,037,649 B |                        175.7 MiB |    32 MiB |                  cleanup passed |
| MOV → AAC                                          |               3 |    146,854,612 B |      1,037,637 B |                        184.7 MiB |    32 MiB |                  cleanup passed |
| 3GP → AAC                                          |               3 |    146,854,456 B |      1,037,649 B |                        186.7 MiB |    32 MiB |                  cleanup passed |
| MPEG-TS → AAC                                      |               3 |    150,441,548 B |      1,037,546 B |                        211.3 MiB |    32 MiB |                  cleanup passed |
| FLV → AAC                                          |               3 |    146,903,486 B |      1,037,649 B |                        184.7 MiB |    32 MiB |                  cleanup passed |
| MKV → Ogg Vorbis                                   |               3 |    222,125,242 B |        106,739 B |                        191.1 MiB |    32 MiB |                  cleanup passed |
| WebM → Ogg Vorbis                                  |               3 |    222,124,822 B |        106,739 B |                        185.0 MiB |    32 MiB |                  cleanup passed |
| OGV → Ogg Vorbis                                   |               3 |    137,218,662 B |      1,346,492 B |                        202.4 MiB |    32 MiB |                  cleanup passed |
| MKV → Ogg Opus                                     |               3 |    222,942,211 B |        922,267 B |                        207.8 MiB |    32 MiB |                  cleanup passed |
| WebM → Ogg Opus                                    |               3 |    222,941,314 B |        922,267 B |                        206.0 MiB |    32 MiB |                  cleanup passed |
| AAC → M4A                                          |               3 |    134,367,785 B |    133,906,114 B |                        179.8 MiB |    32 MiB |                    0.2–16.3 MiB |
| AAC → WAV                                          |               3 |    134,367,785 B |    770,273,358 B |                        186.5 MiB |    32 MiB |                   −3.1–−0.7 MiB |
| AAC → FLAC                                         |               3 |    134,367,785 B |    114,800,971 B |                        167.1 MiB |    32 MiB |                   −6.7–−0.8 MiB |
| MKV → FLAC                                         |               3 |    146,855,294 B |        988,027 B |                        212.6 MiB |    32 MiB |                  cleanup passed |
| MP4 → FLAC                                         |               3 |    146,854,557 B |        986,210 B |                        214.2 MiB |    32 MiB |                  cleanup passed |
| MOV → FLAC                                         |               3 |    146,854,612 B |        986,198 B |                        213.9 MiB |    32 MiB |                  cleanup passed |
| 3GP → FLAC                                         |               3 |    146,854,456 B |        986,210 B |                        214.7 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → WAV                                   |               3 |    156,907,373 B |     11,520,078 B |                        229.2 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → FLAC                                  |               3 |    156,907,373 B |      6,525,834 B |                        194.3 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → AIFF                                  |               3 |    156,907,373 B |     11,520,054 B |                        226.5 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → MP3                                   |               3 |    156,907,373 B |     11,521,300 B |                        197.5 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → Opus                                  |               3 |    156,907,373 B |      5,850,664 B |                        196.8 MiB |    32 MiB |                  cleanup passed |
| 3GP/AMR-NB → Ogg Vorbis                            |               3 |    156,907,373 B |      1,329,515 B |                        214.9 MiB |    32 MiB |                  cleanup passed |
| MPEG-TS → FLAC                                     |               3 |    150,441,548 B |        987,948 B |                        211.6 MiB |    32 MiB |                  cleanup passed |
| FLV → FLAC                                         |               3 |    146,903,486 B |        988,027 B |                        210.7 MiB |    32 MiB |                  cleanup passed |
| AVI → FLAC                                         |               3 |    159,500,442 B |      1,017,396 B |                        223.3 MiB |    32 MiB |                  cleanup passed |
| OGV → FLAC                                         |               3 |    137,218,662 B |     10,205,021 B |                        213.1 MiB |    32 MiB |                  cleanup passed |
| ALAC M4A → WAV                                     |               3 |    140,941,469 B |    153,600,128 B |                        227.1 MiB |    32 MiB |                   12.0–28.9 MiB |
| ALAC M4A → FLAC, fresh-session repeat              |               3 |    140,941,469 B |    138,185,793 B |                        230.4 MiB |    32 MiB |                    9.5–38.7 MiB |
| WAV → ALAC M4A                                     |               3 |    153,600,106 B |    140,941,506 B |                        200.2 MiB |    32 MiB |                   13.5–40.0 MiB |
| FLAC → ALAC M4A                                    |               3 |    138,185,686 B |    140,941,506 B |                        199.1 MiB |    32 MiB |                   11.8–43.8 MiB |
| WMA2 → WAV                                         |               3 |    142,503,082 B |    364,798,078 B |                        190.7 MiB |    32 MiB |                    4.5–34.3 MiB |
| WMA2 → FLAC                                        |               3 |    142,503,082 B |    326,238,814 B |                        191.2 MiB |    32 MiB |                    −0.6–4.7 MiB |
| WAV → WMA2                                         |               3 |    153,600,104 B |     60,000,756 B |                        150.2 MiB |    32 MiB |                    5.8–41.4 MiB |
| FLAC → WMA2                                        |               3 |    138,186,536 B |     60,000,756 B |                        159.9 MiB |    32 MiB |                     0.8–5.1 MiB |
| AAC M4A → WMA2                                     |               3 |    134,807,097 B |    303,139,894 B |                        167.6 MiB |    32 MiB |                  cleanup passed |
| ALAC M4A → WMA2                                    |               3 |    140,941,469 B |     60,001,031 B |                        192.4 MiB |    32 MiB |                  cleanup passed |
| Raw AAC → WMA2                                     |               3 |    134,367,785 B |    300,890,144 B |                        164.8 MiB |    32 MiB |                  cleanup passed |
| MP3 → WMA2                                         |               3 |    136,002,312 B |    255,002,360 B |                        152.1 MiB |    32 MiB |                  cleanup passed |
| AIFF → WMA2                                        |               3 |    201,600,102 B |    157,501,560 B |                        177.2 MiB |    32 MiB |                  cleanup passed |
| Ogg Vorbis → WMA2                                  |               3 |    144,431,506 B |    172,503,065 B |                        148.3 MiB |    32 MiB |                  cleanup passed |
| Ogg Opus → WMA2                                    |               3 |    147,964,541 B |    172,503,065 B |                        166.1 MiB |    32 MiB |                  cleanup passed |
| MKV/AAC → WMA2                                     |               3 |    146,855,294 B |      4,880,823 B |                        211.2 MiB |    32 MiB |                     1.42-1.74 s |
| MP4/AAC → WMA2                                     |               3 |    146,854,557 B |      4,880,823 B |                        205.3 MiB |    32 MiB |                     1.30-1.67 s |
| MOV/AAC → WMA2                                     |               3 |    146,854,612 B |      4,880,799 B |                        197.8 MiB |    32 MiB |                     1.44-1.73 s |
| 3GP/AAC → WMA2                                     |               3 |    146,854,456 B |      4,880,823 B |                        200.9 MiB |    32 MiB |                     1.31-1.78 s |
| MPEG-TS/AAC → WMA2                                 |               3 |    150,441,548 B |      4,880,665 B |                        215.7 MiB |    32 MiB |                     1.57-2.06 s |
| FLV/AAC → WMA2                                     |               3 |    146,903,486 B |      4,880,702 B |                        182.7 MiB |    32 MiB |                     1.29-1.91 s |
| AVI/MP3 → WMA2                                     |               3 |    159,500,442 B |      4,867,872 B |                        215.1 MiB |    32 MiB |                     1.32-1.78 s |
| OGV/Vorbis → WMA2                                  |               3 |    137,218,662 B |     58,503,065 B |                        201.7 MiB |    32 MiB |                     4.96-5.61 s |
| WebM/Opus → WMA2                                   |               3 |    222,941,314 B |      4,503,065 B |                        237.5 MiB |    32 MiB |                     1.62-2.19 s |
| MKV/AAC → AIFF                                     |               3 |    146,855,294 B |      6,244,406 B |                        215.9 MiB |    32 MiB |                     1.08-1.41 s |
| MP4/AAC → AIFF                                     |               3 |    146,854,557 B |      6,242,390 B |                        210.3 MiB |    32 MiB |                     1.11-1.39 s |
| MOV/AAC → AIFF                                     |               3 |    146,854,612 B |      6,242,390 B |                        208.7 MiB |    32 MiB |                     1.10-1.49 s |
| 3GP/AAC → AIFF                                     |               3 |    146,854,456 B |      6,242,390 B |                        197.7 MiB |    32 MiB |                     1.06-1.34 s |
| MPEG-TS/AAC → AIFF                                 |               3 |    150,441,548 B |      6,244,406 B |                        219.1 MiB |    32 MiB |                     1.32-1.97 s |
| FLV/AAC → AIFF                                     |               3 |    146,903,486 B |      6,244,406 B |                        210.1 MiB |    32 MiB |                     1.01-1.47 s |
| AVI/MP3 → AIFF                                     |               3 |    159,500,442 B |      6,227,792 B |                        205.3 MiB |    32 MiB |                     1.05-1.48 s |
| OGV/Vorbis → AIFF                                  |               3 |    137,218,662 B |     74,880,054 B |                        207.4 MiB |    32 MiB |                     2.10-2.61 s |
| WebM/Opus → AIFF                                   |               3 |    222,941,314 B |      5,760,054 B |                        213.2 MiB |    32 MiB |                     1.46-1.70 s |
| WebM/Opus → WAV                                    |               3 |    222,941,314 B |      5,760,078 B |                        190.4 MiB |    32 MiB |                     1.36-1.78 s |
| WebM/Opus → FLAC                                   |               3 |    222,941,314 B |        888,268 B |                        214.8 MiB |    32 MiB |                     1.66-1.91 s |
| WebM/Opus → AMR-NB                                 |               3 |    222,941,314 B |         96,038 B |                        227.5 MiB |    32 MiB |                     2.10-2.29 s |
| WebM/Opus → MP3                                    |               3 |    222,941,314 B |        960,813 B |                        227.0 MiB |    32 MiB |                     1.91-2.59 s |
| WebM/Opus → AAC-LC                                 |               3 |    222,941,314 B |        621,779 B |                        183.7 MiB |    32 MiB |                     3.91-4.50 s |
| AMR-NB to WAV                                      |               3 |    134,229,414 B |  1,342,294,158 B |                        209.7 MiB |    32 MiB |                  cleanup passed |
| AMR-NB to FLAC                                     |               3 |    134,229,414 B |    760,765,211 B |                        166.0 MiB |    32 MiB |                  cleanup passed |
| AMR-WB `.awb` to WAV                               |               3 |    137,420,809 B |  1,441,792,078 B |                        201.3 MiB |    32 MiB |                   72.32-76.10 s |
| AMR-WB `.awb` to FLAC                              |               3 |    137,420,809 B |    531,051,566 B |                        159.8 MiB |    32 MiB |                 122.94-125.22 s |
| AMR-WB `.awb` to MP3                               |               3 |    137,420,809 B |    360,449,037 B |                        172.9 MiB |    32 MiB |                 196.35-200.97 s |
| AMR-WB `.awb` to AIFF                              |               3 |    137,420,809 B |  1,441,792,054 B |                        214.9 MiB |    32 MiB |                   71.72-73.45 s |
| AMR-WB `.awb` to Opus                              |               3 |    137,420,809 B |    346,683,480 B |                        180.2 MiB |    32 MiB |                 152.87-154.81 s |
| AMR-WB `.awb` to AAC-LC                            |               3 |    137,420,809 B |    380,256,896 B |                        209.8 MiB |    32 MiB |                 459.75-583.09 s |
| AMR-WB `.awb` to Ogg Vorbis                        |               3 |    137,420,809 B |    182,985,148 B |                        151.0 MiB |    32 MiB |                 221.03-232.91 s |
| AIFF PCM to FLAC                                   |               3 |    220,800,108 B |     32,365,732 B |                        207.2 MiB |    32 MiB |  read 262,144 B / write 8,344 B |
| Ogg Vorbis to FLAC                                 |               3 |    144,431,506 B |    397,265,921 B |                        198.4 MiB |    32 MiB | read 262,144 B / write 16,617 B |
| Ogg Opus to FLAC                                   |               3 |    147,964,541 B |    386,531,887 B |                        194.4 MiB |    32 MiB | read 262,144 B / write 16,213 B |
| AAC M4A to AIFF                                    |               3 |     36,929,878 B |    201,601,126 B |                        195.4 MiB |    32 MiB |                     3.94-4.38 s |
| ALAC M4A to AIFF                                   |               3 |    140,941,469 B |    153,600,102 B |                        226.2 MiB |    32 MiB |                     5.22-5.86 s |
| Raw AAC to AIFF                                    |               3 |    134,367,785 B |    770,273,334 B |                        172.8 MiB |    32 MiB |                   12.85-13.47 s |
| AMR-NB to AIFF                                     |               3 |    134,229,414 B |  1,342,294,134 B |                        195.1 MiB |    32 MiB |                   65.92-66.64 s |
| MP3 to AIFF                                        |               3 |     50,401,224 B |    201,600,102 B |                        165.8 MiB |    32 MiB |                     5.00-5.96 s |
| FLAC to AIFF                                       |               3 |    138,185,686 B |    153,600,102 B |                        209.5 MiB |    32 MiB |                     3.10-3.59 s |
| WAV to AIFF                                        |               3 |    153,600,106 B |    153,600,102 B |                        172.5 MiB |    32 MiB |                     1.60-2.10 s |
| WMA2 to AIFF                                       |               3 |    142,503,082 B |    364,798,054 B |                        179.0 MiB |    32 MiB |                     7.03-7.38 s |
| Ogg Vorbis to AIFF                                 |               3 |    144,431,506 B |    441,600,054 B |                        169.0 MiB |    32 MiB |                    9.63-10.03 s |
| Ogg Opus to AIFF                                   |               3 |    147,964,541 B |    441,600,054 B |                        180.2 MiB |    32 MiB |                   19.00-19.65 s |
| AAC M4A to Ogg Vorbis                              |               3 |     36,929,878 B |      3,723,084 B |                        160.9 MiB |    32 MiB |                   18.54-19.25 s |
| ALAC M4A to Ogg Vorbis                             |               3 |    140,941,469 B |     12,155,861 B |                        201.0 MiB |    32 MiB |                   19.07-19.45 s |
| Raw AAC to Ogg Vorbis                              |               3 |    134,367,785 B |     17,146,674 B |                        165.1 MiB |    32 MiB |                   63.17-64.10 s |
| AMR-NB to Ogg Vorbis                               |               3 |    134,229,414 B |    154,581,919 B |                        156.0 MiB |    32 MiB |                 239.78-243.43 s |
| MP3 to Ogg Vorbis                                  |               3 |     50,401,224 B |      3,710,193 B |                        164.0 MiB |    32 MiB |                   20.05-20.48 s |
| FLAC to Ogg Vorbis                                 |               3 |    138,185,686 B |     12,155,741 B |                        158.0 MiB |    32 MiB |                   17.07-17.81 s |
| WAV to Ogg Vorbis                                  |               3 |    153,600,106 B |     12,155,741 B |                        160.6 MiB |    32 MiB |                   16.12-16.44 s |
| WMA2 to Ogg Vorbis                                 |               3 |    142,503,082 B |     28,839,568 B |                        155.3 MiB |    32 MiB |                   38.79-39.21 s |
| AIFF to Ogg Vorbis                                 |               3 |    201,600,102 B |      3,730,840 B |                        164.0 MiB |    32 MiB |                   17.92-18.14 s |
| Ogg Opus to Ogg Vorbis                             |               3 |    147,964,541 B |     36,194,998 B |                        159.8 MiB |    32 MiB |                   57.51-58.47 s |
| GZIP compress                                      |               1 |          256 MiB |         streamed |                        172.4 MiB |         0 |                     <= 53.6 MiB |
| GZIP decompress                                    |               1 |        256.1 MiB |         streamed |                        145.0 MiB |         0 |                     <= 33.2 MiB |
| BZIP2 compress                                     |               3 |    268,435,456 B |    270,593,081 B |                        139.2 MiB |     8 MiB |                  cleanup passed |
| BZIP2 decompress                                   |               3 |    270,593,081 B |    268,435,456 B |                        140.4 MiB |     8 MiB |                  cleanup passed |
| TAR -> TAR.BZ2                                     |               3 |    268,436,992 B |    270,592,763 B |                        136.6 MiB |     8 MiB |                  cleanup passed |
| TAR.BZ2 -> TAR                                     |               3 |    270,592,763 B |    268,436,992 B |                        137.0 MiB |     8 MiB |                  cleanup passed |
| XZ compress                                        |               3 |    268,435,456 B |    268,448,840 B |                        172.7 MiB |    48 MiB |                  cleanup passed |
| XZ decompress                                      |               3 |    268,448,840 B |    268,435,456 B |                        203.0 MiB |    48 MiB |                  cleanup passed |
| TAR -> TAR.XZ                                      |               3 |    268,436,992 B |    268,449,796 B |                        175.0 MiB |    48 MiB |                  cleanup passed |
| TAR.XZ -> TAR                                      |               3 |    268,449,796 B |    268,436,992 B |                        173.7 MiB |    48 MiB |                  cleanup passed |

The 10 GiB row's **210.3 MiB is incremental Chrome private memory**, not the
converted-file size. That production-browser remux genuinely read
10,737,988,703 bytes and wrote 10,746,764,442 bytes in 92.853 seconds; the full
output was hashed, packet-traversed, independently validated, and then deleted.

That historical single save does not qualify repeated conversions.
In a [new Linux Chrome repeat](evidence/2026-12-21T03-13-12Z-mkv-scheduled-series.html)
the private worker produced two verified 9.51 GB MP4s, then cancelled
the third when whole-tree private resident memory rose 252.395 MiB
above blank. Lossless HEVC MKV → MP4 remains unavailable.

That fast result is a stream-copy remux, not a codec re-encode. Separate
production-browser evidence proves genuine HEVC-to-VP8 scaling: a valid
37,460,711-byte Matroska source produced a 7,106,592-byte VP8 WebM at 155.6 MiB
worst complete-Chromium incremental private memory, while the untouched
2,958,573,265-byte `test.mkv` produced a 921,524,214-byte VP8 WebM at 208.8 MiB.
The 78.98x input and 129.67x output growth caused only 1.34x memory growth. The
full source completed three byte-repeatable runs in 2,682.0-2,687.1 seconds;
each held reads, writes, and queued bytes to 256 KiB and pending operations to
one. The independent source/output codec probes make an extension-only change
impossible. `evidence/size-independent-memory-audit-2026-09-07.json` retains the
exact raw-report hashes, calculations, limitations, and cleanup record without
retaining any converted copy.

The historical direct-writer core was also compared with the ordinary 256 KiB core
on the exact protected 2,958,573,265-byte source in Chrome 152. Both three-run
sets produced the same 2,962,151,538-byte SHA-256 output. The retained 1 MiB
specialist's median was 36.064 seconds (82.14 MB/s), versus 43.141 seconds
(68.66 MB/s) for the candidate: 16.4% less elapsed time and 19.6% more
throughput. Both stayed below 250 MiB with one pending write. The slower
candidate was reverted and its converted outputs and bulky reports were
deleted after the compact comparison was recorded in
`evidence/remux-performance-audit-2026-08-28.json`.

A historical Chrome 150 report completed an older engine build in 17.42–23.30
seconds, but its output bytes/hash differ from the current build and the browser
version also changed. It is therefore not treated as a controlled candidate for
the current A/B. Investigating that historical build/browser performance gap
remains open under P-08 rather than being mislabeled as a proven regression in
one component.

The optimized level-1 BZIP2 encoder completed its 256 MiB-class runs in
38.94-39.85 seconds; decompression completed in 23.50-23.94 seconds. All four
profiles held reads to 262,144 bytes, writes and queued bytes to 65,536, one
pending operation, one conversion worker, and 8 MiB of Wasm memory. Python's
independent standard-library decoder verified compressed output bytes and
SHA-256; raw/TAR outputs were streamed to exact SHA-256 checks. The category
runner then removed every large source, browser output, and Chrome profile.

The preset-0 XZ encoder completed its 256 MiB-class runs in 51.51-56.84
seconds; XZ decompression completed in 6.21-6.98 seconds. Every run held reads
to 262,144 bytes, writes and queued bytes to 65,536, one pending operation, one
conversion worker, and 48 MiB of Wasm memory. Python's independent standard
library decoded compressed results and checked exact bytes and SHA-256. Stress
fixture preparation compresses the independent raw and TAR references in
parallel; the production conversion itself remains one bounded job.

Representative three-run category peaks from the same full-process-tree
profiler:

| Category/profile                    |        Source | Worst incremental private memory | Output validation                                                                                     |
| ----------------------------------- | ------------: | -------------------------------: | ----------------------------------------------------------------------------------------------------- |
| Images, BMP -> WebP                 |  24,883,254 B |                        239.6 MiB | native decode, dimensions, alpha/fidelity                                                             |
| Images, BMP -> ICO                  |  24,883,254 B |                         86.3 MiB | native ICO/PNG decode, dimensions, SSIM                                                               |
| Images, tiled TIFF -> PNG           |  50,338,032 B |                        164.1 MiB | native PNG decode, dimensions, SSIM 1.0 against streamed reference                                    |
| Images, JPEG XL -> PNG              |     630,393 B |                        202.4 MiB | exact repeatable PNG hash, native decode, dimensions, SSIM 1.0                                        |
| Images, animated JPEG XL -> PNG ZIP |   1,315,111 B |                        229.1 MiB | repeatable ZIP hash; all eight frames exactly match independent native decode; timing manifest        |
| Images, PNG -> JPEG XL              |     780,611 B |                        223.0 MiB | repeatable lossless JXL hash; native decode, dimensions, SSIM 1.0                                     |
| Images, AVIF -> JPEG XL             |     100,464 B |                        244.0 MiB | repeatable lossless JXL hash of Chromium-decoded pixels; independent native decode and dimensions     |
| Images, BMP -> JPEG XL              |  24,883,254 B |                        224.0 MiB | bounded direct BMP rows; repeatable exact lossless JXL pixels and native decode                       |
| Images, animated GIF -> JPEG XL     |     281,853 B |                        222.0 MiB | eight exact RGBA frames; exact 250 ms timing, microsecond timebase, infinite loop, repeatable output  |
| Images, WebP -> AVIF                |      28,496 B |                        240.7 MiB | repeatable genuine AV1 image; native decode, dimensions, visual fidelity                              |
| Images, animated GIF -> AVIF        |     281,853 B |                        237.5 MiB | repeatable all-frame AVIF; exact 250 ms timing, microsecond timebase, infinite loop, alpha validation |
| Audio, MP3 -> WAV                   |  50,401,224 B |                        247.6 MiB | full decode and APSNR                                                                                 |
| Records, JSON -> NDJSON             | 293,633,883 B |                        229.3 MiB | independent streamed hash/parse                                                                       |
| Records, CSV -> JSON                | 134,423,894 B |                        204.5 MiB | exact streamed output hash/parse                                                                      |
| Records, TSV -> JSON                | 134,423,894 B |                        194.1 MiB | exact streamed output hash/parse                                                                      |
| Records, JSON -> CSV                | 293,633,883 B |                        185.8 MiB | exact streamed output hash/parse                                                                      |
| Records, JSON -> TSV                | 293,633,883 B |                        212.1 MiB | exact streamed output hash/parse                                                                      |
| Records, XML -> NDJSON events       | 134,218,700 B |                        165.1 MiB | independent streamed hash/parse                                                                       |
| Archives, TAR -> TAR.GZ             | 268,436,992 B |                        219.3 MiB | full TAR validation                                                                                   |
| Compression, bytes -> BZIP2         | 268,435,456 B |                        139.2 MiB | independent Python BZIP2 decode and SHA-256                                                           |
| Compression, BZIP2 -> bytes         | 270,593,081 B |                        140.4 MiB | exact streamed output SHA-256                                                                         |
| Archives, TAR -> TAR.BZ2            | 268,436,992 B |                        136.6 MiB | streamed USTAR validation plus independent BZIP2 decode/SHA-256                                       |
| Archives, TAR.BZ2 -> TAR            | 270,592,763 B |                        137.0 MiB | streamed USTAR validation and exact SHA-256                                                           |
| Archives, TAR.BZ2 -> ZIP            | 270,592,763 B |                        190.5 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Compression, bytes -> XZ            | 268,435,456 B |                        172.7 MiB | independent Python LZMA decode and SHA-256                                                            |
| Compression, XZ -> bytes            | 268,448,840 B |                        203.0 MiB | exact streamed output SHA-256                                                                         |
| Archives, TAR -> TAR.XZ             | 268,436,992 B |                        175.0 MiB | streamed USTAR validation plus independent Python LZMA decode/SHA-256                                 |
| Archives, TAR.XZ -> TAR             | 268,449,796 B |                        173.7 MiB | streamed USTAR validation and exact SHA-256                                                           |
| Archives, TAR.XZ -> ZIP             | 268,449,796 B |                        228.8 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.GZ -> TAR.BZ2         | 268,517,551 B |                        168.7 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.GZ -> TAR.XZ          | 268,517,551 B |                        191.6 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.BZ2 -> TAR.GZ         | 270,592,763 B |                        183.9 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.BZ2 -> TAR.XZ         | 270,592,763 B |                        195.9 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.XZ -> TAR.GZ          | 268,449,796 B |                        239.9 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.XZ -> TAR.BZ2         | 268,449,796 B |                        209.4 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR -> 7Z                 | 268,436,992 B |                        216.9 MiB | 3-run adaptive COPY/LZMA2 gate plus native entry size/SHA-256                                         |
| Archives, 7Z -> TAR                 | 268,435,574 B |                        199.8 MiB | native libarchive listing plus entry size/SHA-256                                                     |
| Archives, 7Z -> TAR.GZ              | 268,435,574 B |                        222.7 MiB | native libarchive listing plus entry size/SHA-256                                                     |
| Archives, 7Z -> ZIP                 | 268,435,574 B |                        218.3 MiB | independent ZIP entry size/SHA-256                                                                    |
| Archives, ZIP -> TAR                | 268,517,517 B |                        194.4 MiB | libarchive entry size/SHA-256                                                                         |
| Archives, ZIP -> TAR.GZ             | 268,517,517 B |                        194.5 MiB | libarchive entry size/SHA-256                                                                         |
| Archives, ZIP -> TAR.BZ2            | 268,517,517 B |                        160.6 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, ZIP -> TAR.XZ             | 268,517,517 B |                        195.7 MiB | 3-run native entry size/SHA-256 validation                                                            |
| Archives, TAR.GZ -> ZIP             | 268,517,551 B |                        201.1 MiB | libarchive entry size/SHA-256                                                                         |
| Subtitles, WebVTT -> TTML           |  73,788,904 B |                        204.5 MiB | exact streamed output hash                                                                            |
| Documents, TXT -> DOCX              |  67,130,000 B |                        148.0 MiB | ZIP CRC/OOXML structure plus streamed SAX text SHA-256                                                |
| Documents, TXT -> ODT               |  67,130,000 B |                        161.1 MiB | ODF ZIP/mimetype/manifest structure plus streamed SAX text SHA-256                                    |
| Ebooks, TXT -> EPUB                 |  67,130,000 B |                        135.5 MiB | EPUB OCF/package/navigation structure plus streamed SAX text SHA-256                                  |
| Documents, Markdown -> HTML         | 141,110,000 B |                        194.6 MiB | exact streamed output hash                                                                            |
| Ebooks, Markdown -> EPUB            | 141,110,000 B |                        198.9 MiB | EPUB OCF/package/navigation/XHTML structure plus streamed SHA-256                                     |
| Documents, HTML -> TXT              | 143,850,123 B |                        231.6 MiB | exact streamed output hash                                                                            |
| Documents, DOCX -> TXT              | 134,218,659 B |                        217.9 MiB | exact streamed output hash                                                                            |
| Ebooks, EPUB -> TXT                 | 134,219,595 B |                        205.5 MiB | exact streamed output hash                                                                            |
| Spreadsheets, XLSX -> CSV           | 135,267,834 B |                        218.4 MiB | exact streamed output hash                                                                            |
| Presentations, PPTX -> TXT          | 135,296,355 B |                        217.4 MiB | exact streamed output hash                                                                            |
| Documents, ODT -> TXT               | 135,267,233 B |                        191.1 MiB | exact streamed output hash                                                                            |
| Spreadsheets, ODS -> CSV            | 135,267,401 B |                        196.2 MiB | exact streamed output hash                                                                            |
| Presentations, ODP -> TXT           | 135,272,481 B |                        199.1 MiB | exact streamed output hash                                                                            |
| Video, MOV -> MP4                   | 149,251,969 B |                        168.2 MiB | native packet traversal and HEVC/AAC probe                                                            |
| Audio, MOV -> M4A                   | 149,251,969 B |                        164.5 MiB | full AAC decode and metadata probe                                                                    |
| Audio, MOV -> WAV                   | 149,251,969 B |                        195.3 MiB | full PCM decode and APSNR                                                                             |
| Video, 3GP -> MP4                   | 167,130,850 B |                        209.6 MiB | native packet traversal and H.264/AAC probe                                                           |
| Audio, 3GP -> M4A                   | 167,130,850 B |                        204.8 MiB | full AAC decode and metadata probe                                                                    |
| Audio, 3GP -> WAV                   | 167,130,850 B |                        193.7 MiB | full PCM decode and APSNR                                                                             |
| Video, MPEG-TS -> MP4               | 175,444,796 B |                        215.6 MiB | native packet traversal and H.264/AAC probe                                                           |
| Audio, MPEG-TS -> M4A               | 175,444,796 B |                        220.2 MiB | full AAC decode and metadata probe                                                                    |
| Audio, MPEG-TS -> WAV               | 175,444,796 B |                        243.7 MiB | full PCM decode and APSNR                                                                             |
| Video, FLV -> MP4                   | 167,517,193 B |                        193.1 MiB | native packet traversal and H.264/AAC probe                                                           |
| Audio, FLV -> M4A                   | 167,517,193 B |                        213.2 MiB | full AAC decode and metadata probe                                                                    |
| Audio, FLV -> WAV                   | 167,517,193 B |                        192.4 MiB | full PCM decode and APSNR                                                                             |
| Video, AVI -> MP4                   | 230,929,466 B |                        199.4 MiB | native packet traversal and MPEG-4 Part 2/MP3 probe                                                   |
| Audio, AVI -> WAV                   | 230,929,466 B |                        225.1 MiB | full PCM decode and APSNR                                                                             |

The MPEG-TS stress source is a genuine 175,444,796-byte H.264/AAC transport
stream. With the synchronous bounded worker reader, MP4 stream copy completed in
2.14-2.42 seconds, M4A extraction in 1.51-1.69 seconds, and full AAC-to-PCM WAV
conversion in 4.21-4.81 seconds. Every read remained at or below 262,144 bytes;
the complete input and output were never mirrored into JavaScript or MEMFS.

The 3GP stress source is a genuine 167,130,850-byte H.264/AAC 3GPP file.
3GP-to-MP4 completed in 1.66-1.93 seconds, 3GP-to-M4A in 1.12-1.50 seconds,
and 3GP-to-WAV in 3.66-3.91 seconds. All nine runs produced byte-identical
outputs per route, stayed inside the 262,144-byte I/O bound, passed native
packet traversal or full audio validation, and deleted the large generated 3GP
and converted copies after measurement.

The FLV stress source is a genuine 167,517,193-byte H.264/AAC Flash Video file.
FLV-to-MP4 completed in 1.64-1.85 seconds, FLV-to-M4A in 1.16-1.42 seconds,
and FLV-to-WAV in 3.44-3.93 seconds. All nine runs retained the 262,144-byte
read/write bound, passed native packet or decode validation, and deleted the
generated source and outputs after measurement.

The AVI stress source is a genuine 230,929,466-byte MPEG-4 Part 2/MP3 file.
AVI-to-MP4 completed in 2.11-2.44 seconds by copying packets without re-encoding;
AVI-to-WAV completed in 3.97-4.30 seconds. All six runs stayed within the
262,144-byte I/O bound, produced byte-identical outputs per route, passed native
packet traversal or full decoded-audio APSNR validation, and deleted the large
generated AVI and converted copies after measurement.

The raw AAC stress source is a genuine 134,367,785-byte, 4,011.84-second AAC-LC
ADTS stream. AAC-to-M4A completed in 1.81-2.23 seconds with an exact elementary
packet SHA-256 match after removing ADTS framing. AAC-to-WAV completed in
19.20-19.62 seconds and AAC-to-FLAC in 22.02-22.50 seconds; both decoded-audio
comparisons measured 154.165 dB APSNR per channel. Every run kept reads at or
below 262,144 bytes, held at most one queued write, and the category cleanup
deleted the generated stress source and every converted copy.

The six container-to-FLAC routes share one optimized stress-fixture pass: a
single 65-second high-bitrate H.264/AAC encode is stream-copied into MKV, MP4,
MOV, 3GP, MPEG-TS, and FLV. All six 146.9–150.4 MB sources are generated in
3.89 seconds under `fixtures/stress`. Eighteen Chrome conversions completed in
1.21–1.98 seconds at 210.7–214.7 MiB worst incremental private memory, produced
repeatable FLAC, passed independent decoded-audio validation, and left no
generated source or converted copy after category cleanup.

AVI/MP3 and OGV/Vorbis FLAC extraction reuse two codec-specific stress
fixtures generated concurrently in about 11 seconds. The OGV generator was
reduced from roughly 19 seconds to 10.63 seconds by using Vorbis quality 0 while
stream-copying the 137 MB Theora payload. A fully copied Vorbis experiment was
rejected because repeated codec-delay samples produced 782.587 seconds of FLAC
from 780 seconds of timestamps; that failure remains retained. The continuous
Vorbis fixture passed 3/3 in 3.39–3.75 seconds at 213.1 MiB; AVI passed in
1.26–1.60 seconds at 223.3 MiB. Every source and output was removed after
validation.

**Private Linux MKV diagnostics.** These are not selectable conversions.
[The small CPU pilot](evidence/2026-12-21-linux-mkv-pilot.json) uses the
same pinned FFprobe revision as the Windows reference. The system probe
disagreed on the AAC startup trim. The pinned check requires matching
decoded PCM, 564 AAC packets, a 1,024-sample skip and 563 decoded frames,
plus 288 HEVC pictures and matching packet timestamps and contents.

The [5.35 GB test](evidence/2026-12-21-linux-mkv-scale.html) produced a
5,350,648,699-byte MP4 in 17.466 seconds of worker time. This is stream
copy. The synthetic MKV and finished MP4 each matched their own archived
full decode reference by complete SHA-256. No personal input or converted
output is transferred. The runner generates the large input from a
public test fixture and removes the output after validation.

Linux reports private resident pages from
[smaps_rollup](https://docs.kernel.org/filesystems/proc.html), not Windows
Private Bytes. The observer counts the entire browser tree and includes
private huge pages, rejects swapped readings and reports RSS separately.
The 5.35 GB peak was 170.020 MiB over blank. Both initial near-10 GB
diagnostics stopped on missing readings; the
[second attempt](evidence/2026-12-21-linux-mkv-near.html) would have
needed 108 ms to recover a complete 100 ms tick. Read the receipts without
recreating any video: `node scripts/report-linux-mkv.mjs --check` and
`node scripts/report-linux-mkv.mjs --check --near`.

After correcting how the monitor handles transient process exits and
how the validator distinguishes seeks from selected input length,
the [9.51 GB Linux job](evidence/2026-12-21-linux-mkv-seek-aware.html)
matched all 9,512,261,399 MP4 bytes in 34.104 seconds of browser work.
All 344 active samples were present, peak 182.797 MiB over blank. The
post-job measurement was 99.402 MiB above loaded idle (limit 96).
The file was removed but the route **did not pass**. Replay with
`node scripts/report-linux-mkv.mjs --check --seek-aware`.

**One transferable output buffer (private).** The follow-up
[writer comparison](evidence/2026-12-21T00-48-22Z-mkv-writer-pair.html)
uses one converter worker and a second, short-lived file worker.
For each real FFmpeg output callback the converter copies shared Wasm
bytes into one reusable, unshared 1 MiB slot and transfers its ownership
to the file worker. Only the occupied view is written. The file worker
returns the slot after the write settles; another write must wait for it.
On close or abort the worker releases its lock and terminates. This is
not an OS zero-copy claim. The control writes from the same slot in
the converter worker. Neither path buffers a whole file.

On the same Ubuntu runner, both outputs matched all 9,512,261,399
reference bytes. The control failed cleanup at +98.246 MiB and the
transfer trial passed at +64.012. The principal renderer's post-job
increase was +55.883 vs +26.156 MiB, respectively. This does not prove
a particular allocator caused the difference. Transfer was slightly
slower (39.516 vs 39.264 seconds) with a higher active peak (182.996
vs 163.680 MiB). Both are single headless, synthetic observations,
not approval to expose the held profile. Replay locally without media:
`node scripts/report-linux-mkv-writer-pair.mjs --check`.

The [same-tab follow-up](evidence/2026-12-21T01-15-38Z-mkv-transfer-series.html)
shows why the transfer worker remains private. All three 9.51 GB
HEVC/AAC remuxes matched the independently validated MP4, with peaks
of 177.137, 201.043 and 223.215 MiB over blank. All outputs were
deleted, but memory after cleanup was 86.973, 93.992 and 125.574 MiB
above the original loaded baseline. The last save exceeded the 96 MiB
cleanup limit. Replay the receipts without recreating the files:
`node scripts/report-linux-mkv-writer-pair.mjs --check --series`.

The [worker lifetime control](evidence/2026-12-21T01-33-53-745Z-mkv-transfer-lifetime.json)
and [shutdown trial](evidence/2026-12-21T01-38-02-557Z-mkv-transfer-lifetime.json)
track actual worker creation and closure across three small saves
without reloading. The private converter now calls `close()` after
settling the destination and posting its final response. The owning
page retains its termination fallback. In Chrome 159 only the new
idle worker remained after each trial save. These small diagnostics
do not establish large-file or native-picker support.

A [later Linux diagnostic](evidence/2026-12-21T03-58-05Z-mkv-renderer-regions.html)
measured 100.105 MiB above loaded idle after a second 9.51 GB remux.
The same renderer's private V8-labelled mappings rose from 17.879 to
43.496 MiB between cleanup observations. This is not a measurement of
live JavaScript objects and does not prove an allocation source.

The private transfer route now runs the normal worker at startup but
leaves no idle replacement after a successful save. It releases the
completed worker and storage lock, keeping the coordinator available
for the next job. The next start creates a fresh worker and queues
one start request. A cancellation during startup is forwarded when the
worker becomes ready. A failed or cancelled job still follows the
normal replacement and cleanup path. Public profiles are unchanged.
See the [same-tab test](evidence/2026-12-21T04-10-07-565Z-mkv-transfer-lifetime.json)
and [interruption recovery](evidence/2026-12-21T04-12-10-767Z-mkv-transfer-small.json).
The [9.51 GB diagnostic](evidence/2026-12-21T04-14-59Z-mkv-standby-series.html)
stopped before its first complete save on an unavailable active memory
sample. This trial predated the packed writer and minimum reads.

On the [Windows original with on-demand restart](evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats.html),
two complete outputs matched the reference. The third attempt reached
375.336 MiB and was cancelled. This predates the packed writer.

The [packed writer](evidence/2026-12-21T06-43-17-244Z-mkv-transfer-original-repeats.html)
shares one 1 MiB slot across adjacent MP4 writes. It waits for its
return before reuse and acknowledges only bytes accepted by the file
writer. On the original, 4,740 callbacks became 2,852 writes, and
three same-tab saves plus a fresh save matched the decoded reference.
The [private minimum-read trial](evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.html)
also passed on that file, using one 256 KiB input buffer and 11,290
reads per save. Neither result makes this a public conversion.

The [picked-file check](evidence/2026-12-21T08-45-58-198Z-mkv-mp4-picker.html)
uses the normal destination button in a separate loopback-only
production build. Only the OS dialog is adapted to return a browser
file handle. No test bridge, automatic MP4 selection or full-size
staging copy. The corrected writer ran after a picker dismissal and
retry on a synthetic case, then on the entire 2,958,573,265-byte
original. The latter produced a 2,962,151,594-byte MP4 in 64.202 s
from click to confirmed save, with +183.441 MiB peak private memory.
Both complete files matched independently validated references.
The [ordinary build](evidence/2026-12-21T08-49-14-056Z-mkv-publication-ui.json)
still withholds the route. This did not exercise a physical drive
picker or resolve the separate local scale and network failures.
Use `node scripts/report-mkv-picker.mjs --check` to replay the graph
and CSV without creating any files.

With the new reader the [5.35 GB trial](evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
produced one verified MP4 in 87.047 s. Peak private memory on the
second attempt reached 368.574 MiB above blank. Chrome’s on-device
model service used 286.141 MiB at the peak; no processes were excluded.
The partial output was removed. The minimum-read path is experimental
and is not used by the public converter.

On a [separate Windows CPU runner](evidence/2026-12-21T07-56-21Z-windows-mkv-5gb.html),
the same 5,347,972,392-byte input produced four verified MP4s with
30.129–31.397 s worker time and at most +188.211 MiB above blank.
This was a different Windows installation, Chrome patch and application
bundle. The longer session ended at 172.056 s, before the point where
the model process appeared locally. This does not clear the local hold.

| 5.35 GB, completed saves only | Local Windows | Hosted Windows |
| --- | ---: | ---: |
| Calls into the input stream per save | 20,401 | 20,401 |
| Time waiting for those reads | 74.687 s | 0.810–0.862 s |
| Write handoffs that found the previous write pending | 100 / 5,401 | 5,400 / 5,401 |
| Output bytes matching the full reference | 5,350,648,699 | 5,350,648,699 |

The local output and generated source shared a USB-connected volume.
Read waits include browser scheduling and may overlap writing; they
are not a pure disk benchmark or an extra cost to add to elapsed time.
Neither setup split output callbacks across slots. A blocked handoff
is a count, not a duration. The two hosts saw different bottlenecks,
not a demonstrated software speedup. Replay the Windows series with
`node scripts/report-windows-mkv-scale.mjs --check`.

The [9.51 GB Windows series](evidence/2026-12-21T08-07-36Z-windows-mkv-near10gb.html)
used the same installed Chrome binaries, application and two workers
as the 5.35 GB hosted test. A fresh CPU runner produced three
9,512,261,399-byte MP4s in one tab, then another in a clean browser.
Each SHA-256 matched the independently decoded reference. This is a
lossless HEVC/AAC remux, not video encoding.

| Hosted Windows · three consecutive saves + one fresh | 5.35 GB | 9.51 GB |
| --- | ---: | ---: |
| Median worker time, consecutive saves | 30.843 s | 65.114 s |
| Median input throughput | 165.36 MiB/s | 139.25 MiB/s |
| Peak private memory above blank, all saves | 188.211 MiB | 161.609 MiB |
| Highest cleanup above loaded idle | 66.930 MiB | 22.672 MiB |
| Valid active process-tree readings | 2,438 / 2,438 | 5,319 / 5,319 |

The second 9.51 GB save ran from 127.733 to 192.585 seconds after
Chrome started. Between 180 and 181 seconds the whole tree peaked at
+144.863 MiB. The local spike did not recur on that machine. The
runner used a real OPFS-backed file handle, not a manual external
destination. Public availability remains unchanged. Replay with
`node scripts/report-windows-mkv-scale.mjs --check --near`.

The [three Linux CPU saves](evidence/2026-12-21T07-31-46Z-mkv-minimum-series.html)
used the minimum reader, packed writer and on-demand restart together.
Chrome remuxed a 9,507,509,956-byte generated MKV into a 9,512,261,399-byte
MP4 in 34.271, 36.006 and 34.211 seconds of worker time. The video and
audio were copied without re-encoding. Each complete file matched the
independently decoded reference by SHA-256. Maximum Linux private resident
increase over blank was 222.109 MiB; the third cleanup was 94.277 MiB
above loaded idle. This same-tab test used a browser storage handle,
not a manual file picker. It does not override the Windows failure.

The [earlier eager restart](evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.html)
passed three same-session saves and one fresh-session save in
headless Chrome 159. The private remux preserved the HEVC/AAC streams:
2,958,573,265 bytes in, 2,962,151,594 bytes out. Each complete output
matched the previously decoded MP4 by SHA-256. Peak incremental private
memory was 199.410 MiB, with at most 58.219 MiB remaining above loaded
idle after each job. All four outputs were removed. The changed
[near-10 GB Linux attempt](evidence/2026-12-21T01-43-19Z-mkv-cooperative-series.html)
cancelled partway through its first save when a whole-tree reading
was unavailable. Neither result qualifies a public HEVC/AAC MP4 route.

The [5.35 GB Windows repeat](evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.html)
with this separate file worker also failed. The first MP4 matched
the full reference in 94.987 seconds at 166.625 MiB over blank.
Chrome hit 348.184 MiB on the second save. Its on-device model
service used 283.582 MiB at that instant. The test counted every
process, cancelled the job and deleted the partial file. The
[production selector](evidence/2026-12-21T02-15-04-108Z-mkv-publication-ui.json) keeps stream copy
unavailable and warns that MPEG-4 Part 2 output has no audio.

**Rejected experiment: file-worker snapshot** (a0527833). Instead
of transferring the output buffer, this variant kept one 1 MiB slot
in the file worker and let it read from the same shared Wasm heap.
FFmpeg waited for a copy acknowledgement before reusing AVIO memory.
Only a second acknowledgement advanced saved bytes and released the
slot. It still made one application copy per chunk.

On [Windows Chrome 159](evidence/2026-12-21T03-27-12-629Z-mkv-snapshot-small.json),
three small saves reproduced the exact reference MP4, including
recovery from payload cancellation and an injected write rejection.
All five workers closed. The peak over blank was 173.445 MiB and
cleanup was +38.156 MiB above loaded idle. This is a separate private
test, not evidence for the original file, native picker or release.

The [matched Linux test](evidence/2026-12-21T03-36-43Z-mkv-snapshot-pair.html) eliminated
19,204 buffer transfers but went from 41.789 to 75.070 seconds for the
first 9.51 GB save, with 8.934 MiB higher peak and 12.156 MiB higher
cleanup. The next save stopped on an unavailable sample. This variant
is removed. Replay the retained data without regenerating the fixture:
`node scripts/report-linux-mkv-writer-pair.mjs --check --snapshot`.

[H.264 software encoder comparison](evidence/2026-12-21T02-20-13-283Z-software-avc-comparison.html):
the private High and Constrained Baseline trials both produced real
AVC output at the requested 4 Mb/s within tolerance. Neither achieved
the required 0.98 SSIM or passed standalone frame-rate checks. These
results do not affect already supported H.264 packet-copy routes.

**Raw H.264 → MP4 timing.** An Annex B video has no container timestamps.
The MP4 option uses the nominal progressive sequence clock and assumes
constant frame intervals. A missing or unsuitable clock or reordered
pictures cannot be safely converted this way. Use a timestamped input
for variable-rate video. There is no audio in an elementary video file.

The direct writer handles one fragmented MP4 metadata box at a time
(128 KiB maximum), plus a fixed table for up to 6,896 fragment positions
and frame numbers. It sets the media time scale, default and per-frame
durations, fragment decode times and seek times together. Sample data
flows through unchanged. Unexpected layouts fail before commit.

The [timing report](evidence/2026-12-20T22-15-41-962Z-h264-to-mp4-stress.html)
replaces the old MP4 result. FFprobe's raw average of 25 fps gave a
3.84-second estimate for a four-second fixture. Independent packet
durations, the 3GP source and the nominal H.264 clock all support
24 fps. Both the 96-frame control and the 1,560-frame stress source now
match that rate exactly. Chrome wrote three identical 65-second MP4s in
2.592–2.720 seconds each. The older 1.75–2.26 s timings did not qualify
playback cadence; they are not a valid matched speed comparison.
Replay without creating media: `node scripts/report-avc-clock.mjs --check`.
The [fresh and cancellation checks](evidence/2026-12-20T22-20-55-314Z-elementary-video.json)
passed before a test-runner navigation failure. In the separate
[write-failure check](evidence/2026-12-20T22-23-28-661Z-elementary-video.json), the next
save matched the repeated outputs at 230.230 MiB above blank, the highest
observed peak including recovery. Neither interruption left a partial video.

**Raw H.264 → WebM timing.** These two options decode the video and
encode it again as lossy [VP8](evidence/2026-12-20T23-33-50-124Z-h264-to-webm-stress.json) or
[VP9](evidence/2026-12-20T23-33-50-124Z-h264-to-webm-vp9-stress.json). They require a usable progressive clock in
the first 64 KiB and reconstruct constant timing, not variable timestamps.
The decoder can handle reordered pictures. A lower frame-rate cap drops
pictures; a higher cap does not duplicate them. The defaults limit width
to 640 pixels without upscaling and target 600 kbit/s. The options are
limited to 145,801,019 bytes per file. They require WebAssembly JSPI,
workers, cross-origin isolation and direct file access. The encoder uses
one CPU thread with an unshared 32–96 MiB Wasm memory.

At that limit, three qualification saves and two recovery saves per codec
matched the [packaged app](evidence/2026-12-20T23-33-50-124Z-avc-webm-limit.json) byte for byte:
1,560 frames, 65.000 seconds at 24 fps. The packaged VP8/VP9 worker times
were 14.880/21.671 seconds. The faster historical 25 fps results produced
the wrong duration and are not valid speed baselines. Reusing a single
256 KiB VP8 input buffer cut the corrected median from 16.729 to 14.538 s.
The highest full-tree measurement including the small
[online/offline controls](evidence/2026-12-20T23-30-10-965Z-avc-webm-offline.json) was
240.563 MiB. These were headless tests with a browser-backed destination
handle, not manual native-picker or large MKV checks. Replay the receipts:
`node scripts/report-avc-webm-release.mjs --check`.

The earlier H.264 elementary gate reused one fixture pass: a single
65-second high-bitrate encode is remuxed into six containers and extracted to
a 145,801,019-byte Annex B stream. All seven >128 MiB sources were generated
under `fixtures/stress` in 6.26 seconds. The six extraction routes passed in
1.60–3.09 seconds at 207.2–213.8 MiB. Independent validation fully decoded
every output, checked VP8/VP9 visual similarity, and proved that each raw
extraction retained all 1,560 decoded frames. Forced-write tests removed every
partial output, and category cleanup deleted the large sources and converted
copies.

The MPEG-2 elementary gate builds one 136,166,136-byte M2V source and remuxes
five containers concurrently under `fixtures/stress`; all six sources are ready
in 3.78 seconds. Direct M2V-to-MPEG-TS
wrapping passed 3/3 in 1.96–2.30 seconds at 202.0 MiB worst incremental private
memory. MKV, MP4, MOV, AVI, and MPEG-TS extraction passed 3/3 in 1.68–2.31
seconds at 198.6–210.8 MiB. Every run retained one pending write, 262,144-byte
maximum reads, 32 MiB Wasm, byte-repeatable output, and complete independent
decode of all 11,904 frames. Six forced-write cases removed their partial OPFS
outputs. The category's intentionally expensive full-decode validation remains
separate from conversion timing, and cleanup deletes all generated container
sources and converted copies.

For [3GP → M4V](evidence/2026-12-21T09-37-03-496Z-3gp-to-m4v-stress.html), choose a 3GP with
MPEG-4 Part 2 video, not H.264 or H.263. This extracts the first video
without re-encoding. Audio, additional streams and container metadata are
excluded. Raw M4V cannot preserve container timestamps: the 24 fps test
stream decoded to all 1,440 matching pictures, but FFprobe estimated
25 fps on average. Keep a container if exact timing matters.

The [browser profile declaration](media/ffmpeg/browser-remux-profiles.json)
binds 3GP input to the existing M4V writer (native profile 15).
`node scripts/sync-remux-build-profiles.mjs --check` verifies the
280 native profiles and this additional binding against the original
engine and linker hashes. No new codec binary is needed.

For 3GP, MP4 and MOV the worker checks the first video description using
the bounded 64 KiB ISO reader. When packets lack the visual layer header,
the writer restores up to 4 KiB of decoder configuration exactly once.
One 256 KiB reusable input allocation and one bounded write slot brought
the first two 3GP saves from 5.251/7.959 s to 2.083/3.033 s on identical
input. The third took 3.820 s. Six saves in two headless Chrome sessions
passed encoded and decoded hashes. The interrupted saves left no partial
data. Replay reports with `node scripts/report-mobile-m4v.mjs --check`;
use `node scripts/check-mkv-publication-hold.mjs --3gp-m4v-control` for
fresh Windows browser controls, or suffix `repeat` or `recovery` for stress.

The earlier MPEG-4 Part 2 elementary gate continuously encodes one 179,609,473-byte,
60-second, 1,920×1,080 B-frame M4V source in 5.36 seconds and creates the four
container variants concurrently; the complete five-source set was ready in
6.39 seconds. Direct M4V-to-MP4 packet copy passed 3/3 in 1.80–2.25 seconds at
234.2 MiB worst incremental private memory. MKV, MP4, MOV, and AVI extraction
passed 3/3 in 1.63–2.10 seconds at 195.4–211.5 MiB. All fifteen outputs were
byte-repeatable, independently probed, fully decoded through all 1,440 frames,
and removed. Reads and writes stayed at or below 262,144 bytes, only one write
was pending, and Wasm stayed at 32 MiB. The direct-copy design is the fastest
lossless path because it performs no video decode or re-encode.

The ALAC gate used one shared, deterministic 800-second stereo PCM reference.
Its ALAC M4A, FLAC, and WAV sources were respectively 140,941,469 bytes,
138,185,686 bytes, and 153,600,106 bytes. ALAC-to-WAV completed in 5.11-5.39
seconds, ALAC-to-FLAC in 7.43-7.84 seconds, WAV-to-ALAC in 6.14-6.58 seconds,
and FLAC-to-ALAC in 7.52-7.73 seconds. Every result decoded to the same exact
PCM SHA-256, `0a7c4781b220b2d06fc42201618bdce6ea12ccce9fd6ed570de999baafe4e7ff`.
The ALAC encoder fixes prediction order at four to reduce compute while
remaining lossless, fragments M4A for bounded incremental writing, and keeps a
single write of at most 262,144 bytes queued. The near-limit ALAC-to-FLAC route
also passed three additional runs in a fresh Chrome process tree at 230.4 MiB.
Cleanup deleted all three large sources and every converted copy.

The WMA gate used a genuine 142,503,082-byte, 1,900-second WMA2 source plus
153,600,104-byte WAV and 138,186,536-byte FLAC sources. WMA-to-WAV completed
in 7.95-8.20 seconds and WMA-to-FLAC in 12.91-13.56 seconds. WAV-to-WMA2
completed in 11.72-11.98 seconds and FLAC-to-WMA2 in 13.07-13.37 seconds,
using a fixed 320 kbit/s, 48 kHz encoder configuration that preserves mono or
stereo and downmixes larger layouts to stereo. Independent full-decode APSNR
validation passed for every result. All reads stayed at or below 262,144 bytes;
WMA output writes were at most 3,200 bytes, and one write was pending at a
time. Cleanup deleted the three large sources and every converted copy.

The container-to-WMA2 gate reuses that fixed 48 kHz, 320 kbit/s encoder without
adding another Wasm module or worker. Nine certified AAC, MP3, Vorbis, and Opus
container inputs passed 27/27 conversions in 1.29-5.61 seconds. Complete-Chrome
incremental private memory ranged from 182.7 to 237.5 MiB. Every output was
byte-repeatable, genuine ASF/WMA2, fully decoded and ASDR-validated; reads stayed
at or below 262,144 bytes, writes and queueing at 3,200 bytes, and one operation
was pending. Parallel shared-fixture generation keeps the category fast, and its
`finally` cleanup removed about 1.93 GiB of generated media, every converted
copy, and the Chrome profile while retaining only compact reports.

The container-to-AIFF gate reuses the fixed profile-28 PCM decoder and direct
writer without another Wasm module or worker. Nine AAC, MP3, Vorbis, and Opus
container variants passed 27/27 conversions in 1.01-2.61 seconds at 197.7-219.1
MiB complete-Chrome incremental private memory. Every output was byte-repeatable,
genuine signed 16-bit big-endian AIFF, fully traversed and decoded-audio
PSNR-validated; reads stayed at or below 262,144 bytes, writes and queueing at
16,384 bytes, and one operation was pending. Category cleanup removed about
1.93 GiB of generated media, every converted copy, and the Chrome profile.

The optimized WebM/Opus audio gate reuses those existing output profiles and
the same one-worker, 32 MiB Wasm core. WAV, FLAC, AMR-NB, MP3, and AAC-LC each
passed three isolated complete-Chrome runs on a 222,941,314-byte AV1/Opus WebM
in 1.36-4.50 seconds. Worst incremental private memory was 227.5 MiB, leaving
22.5 MiB below the fixed cap. Every output was byte-repeatable, fully decoded,
and independently PSNR- or ASDR-validated; reads stayed at 262,144 bytes or
less, writes at 16,384 bytes or less, and only one operation was pending. An
exact fixture filter generates only the AV1/Opus source and its WebM packet-copy
derivative, reducing peak category media from about 1.93 GiB to about 446 MiB.
The category finalizer deleted both large fixtures, all outputs, and the Chrome
profile while retaining only compact reports.

The container-to-M4A/AMR completion gate uses the same one-worker, 32 MiB
Wasm core and direct destination writer. AVI/MP3-to-M4A passed three Chrome
runs in 1.83-2.22 seconds at 228.4 MiB worst incremental private memory;
OGV/Vorbis-to-M4A passed in 18.74-19.57 seconds at 181.6 MiB; and
WebM/Opus-to-M4A passed in 3.82-4.39 seconds at 229.5 MiB. The M4A outputs are
fragmented AAC-LC, byte-repeatable, fully decoded, and ASDR-validated. Direct
3GP/AMR-NB packet extraction passed in 2.56-2.73 seconds at 205.4 MiB with the
exact compressed-packet SHA-256 retained. All routes bounded reads to 262,144
bytes, writes to at most 75,641 bytes, queueing to one operation, and deleted
their generated sources and converted copies in category cleanup.

The AMR gate used a genuine 134,229,414-byte raw AMR-NB source containing
4,194,669 frames (83,893.38 seconds of decoded audio). AMR-to-WAV completed in
61.54-62.01 seconds and produced 1,342,294,158 bytes; AMR-to-FLAC completed in
124.23-126.93 seconds and produced 760,765,211 bytes. Worst complete-Chrome
incremental private memory was 209.7 MiB for WAV and 166.0 MiB for FLAC. Every
run matched the manifest's exact decoded-PCM SHA-256, kept reads at or below
262,144 bytes, held at most one write, and passed cleanup recovery.

The expanded FLAC-input gate used genuine 2,300-second sources: a
220,800,108-byte PCM AIFF, a 144,431,506-byte Ogg Vorbis stream, and a
147,964,541-byte Ogg Opus stream. AIFF-to-FLAC completed in 6.06-7.02 seconds,
Ogg-to-FLAC in 15.35-15.46 seconds, and Opus-to-FLAC in 25.55-26.09 seconds.
Worst complete-Chrome incremental private memory was respectively 207.2,
198.4, and 194.4 MiB. AIFF matched the exact decoded-PCM SHA-256; both lossy
inputs passed full decoded-audio APSNR validation. Every run kept Wasm at
32 MiB, bounded reads to 262,144 bytes, held one write at a time, produced a
repeatable output hash, and returned near the loaded idle baseline after
cleanup. The category runner then deleted all three sources and outputs.

The AIFF-output gate ran ten source cases three times each, including separate
AAC and ALAC M4A fixtures. Conversion times ranged from 1.60-2.10 seconds for
153,600,106-byte WAV to 65.92-66.64 seconds for the 134,229,414-byte AMR-NB
source; the other eight cases completed in 3.10-19.65 seconds. Worst complete
Chrome incremental private memory was 226.2 MiB for ALAC, leaving 23.8 MiB
below the unchanged limit. Every result probed as AIFF/PCM S16BE, produced a
repeatable hash, kept reads to 262,144 bytes and writes/queueing to at most
32,768 bytes, held one operation at a time, and passed full decoded PCM SHA-256
or APSNR validation. The category reused already generated repository-local
fixtures instead of spending another 520 seconds regenerating them, then its
`finally` cleanup deleted every generated media source, converted copy, and
Chrome profile while retaining the compact tracked JSON manifests and reports
as the durable evidence record.

The AMR-NB-output gate ran ten isolated source cases three times each,
including separate AAC and ALAC M4A fixtures. All 30 conversions passed on
36,929,878-201,600,102-byte sources in 7.67-41.99 seconds. Worst complete-Chrome
incremental private memory was 217.0 MiB, leaving 33.0 MiB below the unchanged
limit. Every result was byte-repeatable, probed as genuine 8 kHz mono AMR-NB
MR122, fully decoded and frame-counted by native FFmpeg, kept reads at or below
262,144 bytes, writes and queueing at 32 bytes, one operation in flight, one
worker, and 32 MiB Wasm. Focused ASDR checks passed all nine public routes. A
hot-path fix now skips `av_audio_fifo_realloc` whenever the preallocated FIFO
already has enough space; this removed the measured MP3 allocation failure and
avoids needless reallocations for all audio conversions. Five independent
fixture jobs run concurrently, reducing generation from roughly 520 seconds to
218.48 seconds (about 58%), and targeted reruns generate only requested inputs.
Generated sources, converted copies, Chrome profiles, and reproducibility build
directories are repository-local and removed by the category or manual cleanup;
only compact manifests and pass/fail reports remain.

The direct delimited/JSON profiles processed 5,490,000 records with one
262,144-byte write in flight. CSV-to-JSON took 18.76-19.14 seconds and
TSV-to-JSON took 18.32-19.93 seconds; both produced the same 299,123,885-byte
JSON array with SHA-256
`d199fc95a7b8093b519d7accc3ff48c4a0b6c59f787f4d46f720d7d15eea33d8`.
JSON-to-CSV took 24.37-25.13 seconds and produced a 139,913,895-byte output
with SHA-256
`6cd8761b2f7c747f19ee5d731a557b7287248524c21fddb73654e54b3b0e67a4`.
JSON-to-TSV took 24.43-24.94 seconds at the same output size with SHA-256
`8a168a9ae550b3e41046d2711be04fa108613d39766879c58ce47927e9d44f96`.
Each three-run category generated only its required source inside this
repository and removed that source, every converted output, and its browser
profile after validation.

The current CSV/TSV parser scans ordinary text spans and keeps one running
record size rather than summing completed fields for each character. Matched
headless CSV-to-TSV runs were 1.77× faster on a six-column file and 2.98×
faster on a 64-column file, with byte-exact outputs. A separate 136.4 MB
candidate run completed in 9.41 seconds at 125.5 MiB incremental full-tree
private memory. The 256 KiB reads and writes and one-write backpressure are
unchanged. [Matched benchmark](evidence/2026-12-08-delimited-speed.json) ·
[Scale control](evidence/2026-12-08-delimited-scale.json).

The QuickTime category used one genuine 149,251,969-byte `qt  ` MOV source for
all nine runs. MOV-to-MP4 completed in 0.87-1.13 seconds, MOV-to-M4A in
0.42-0.69 seconds, and MOV-to-WAV in 9.31-9.77 seconds. Each route produced a
byte-identical SHA-256 across its three runs, kept one write pending with no
more than 262,144 bytes queued, and passed native probing plus full packet or
decode validation. The runner then removed the MOV source, converted outputs,
and browser profiles while retaining only compact reports and the source
manifest.

The DOCX profile produced the same 90,834,111-byte SHA-256
`876c08b205daafe39dd7681d819a69d177262377b345e9144bb82df09025333e`
in all three runs. Conversion took 6.07-6.20 seconds with one 262,144-byte
write in flight; each generated source, converted output, and browser profile
was removed by the category runner after validation.

The optimized EPUB tokenizer produced the same 123,185,664-byte SHA-256
`b9af589a4c25e80cf5139151f9650284e3977968107087b838686ca887d8ca3e`
in all three runs. Conversion took 6.89-6.94 seconds with one 262,144-byte
write in flight. The final worst result was 205.5 MiB after a pre-optimization
run exposed and rejected a 254.3 MiB peak; all generated EPUBs, outputs, and
browser profiles were removed after each profiling session.

The XLSX profile streamed an 812,639-row, 135,267,834-byte workbook to the same
55,148,347-byte SHA-256
`36ec9079f8e98eaf6a64907b2e90c092b465332c8fd0670c0666e08878dfa8f9`
in all three runs. Conversion took 14.67-15.26 seconds with one 262,144-byte
write in flight. The generator emits the large worksheet directly into its ZIP,
the worker emits CSV directly to the destination, and the category runner
removed the generated workbook, converted outputs, and browser profile after
validation.

The PPTX profile streamed 128 slide parts containing 1,339,008 paragraphs from
a 135,296,355-byte presentation to the same 92,391,679-byte SHA-256
`2c32bb680e8ce5d7917ba180829a39b8b9431fc0b460ad5e62776db4bb51bff5`
in all three runs. Conversion took 10.50-10.93 seconds with one 262,144-byte
write in flight and a 217.4 MiB worst process-tree result. The runner removed
the generated presentation, converted outputs, and browser profile after
validation.

The OpenDocument profiles kept one 262,144-byte write in flight and produced
byte-identical results in every run. ODT converted to a 108,212,672-byte TXT
with SHA-256
`143b28eff766ba5468a54a7695eaece6ee13565f25c41d33b99052f8111b487d`
in 10.38-10.90 seconds. ODS converted to a 37,117,581-byte CSV with SHA-256
`9efff69354574231912bd1218ebc414d694fc4075fcb617faa970d830ddd55ea`
in 8.61-8.67 seconds. ODP converted to a 109,181,183-byte TXT with SHA-256
`4356ce436790659471e1a0a2624affaba48afe003bb38b0b5b8c0359bf797c03`
in 10.34-10.56 seconds. The category runner generated only one large package at
a time inside this repository and removed every generated source, converted
output, and browser profile after validation.

The three historical MKV → MP4 outputs (not public) shared SHA-256
`aff831693c020c02a0163e25d0f08a7529d0fb0e4022f0cb984c60d90348334a`
and completed in 9.3–16.2 seconds with the compatibility-gated Wasm build.
The 1 MiB shared direct-writer runs produced the same byte-identical hash in
17.42, 22.26, and 23.30 seconds, compared with the prior 256 KiB direct-write
baseline of 33.00 seconds. The slowest optimized run is 29.4% faster and the
mean is 36.4% faster. The bounded path uses one fixed shared payload, one private
writer copy, one write in flight, a persistent stream writer, and a second
worker. Each project-local validation output was deleted after native probing;
the report records `destinationMode: "direct-handle"` separately from
synchronous OPFS evidence.
The three M4A outputs shared SHA-256
`334d44f28c7eefc4c2393b32db991c886c32444254868b1e4c602252f40f8a38`.
The three MP4-to-M4A outputs shared SHA-256
`1efb42d762b766f67f70471a6e2b628aedf8a0e183293aff824226ae83c669a1`,
completed in 2.58–2.89 seconds, retained Hindi 5.1 AAC, and passed full native
decode.
The three WAV outputs shared SHA-256
`659d36eac2310b7d20d8c694a8eafb11760061def608a9241a64913fc003e1eb`.
The 256 KiB direct coalescer produced that same 7,107,834,734-byte WAV from
`test.mkv` in 126.14 seconds, 19.5% faster than the prior fastest 156.72-second
bounded run, while peaking at 186.7 MiB incremental private memory. On the
50,401,224-byte MP3 stress source, the uncoalesced direct baseline took 65.22
seconds. Three optimized runs took 3.36-3.60 seconds (18.1-19.4x faster),
produced the same 201,600,128-byte output and SHA-256
`b32ef83ee6cf931c48f0430696a39ebab4b96eb950262c593ec0ad959e4288b3`,
kept one pending write and at most 260,574 queued bytes, and peaked at 191.9
MiB. Independent probes and full native decodes passed for the WAV, M4A, and
FLAC direct-save paths; injected write failure discarded the partial WAV.
The three MP4-to-WAV outputs shared SHA-256
`d489b3567851a1f2bace1a8a9915bd52f6d819daa7c1ec8674af951e1330887a`,
completed in 93.11–93.94 seconds, retained 48 kHz 5.1 audio as PCM s16le,
and passed full decoded-audio APSNR at 153.7 dB or better on every channel.
The three MPEG-4 Part 2 outputs shared SHA-256
`457f9da69f4234f2ee39c6103ef597b4b735ba90de34d4d124f1d1fe55326e42`,
completed in 3,091.2–3,096.1 seconds, passed full native decode at 1920×804,
and produced midpoint SSIM 0.991884. On the fixed 120-second fixture, the final
two-thread/four-worker specialist core completed in 27.20 seconds versus 59.59
seconds for the prior single-thread core, a 2.19× speedup without changing the
2 Mbit/s encode or dimensions. Four codec threads reached 16.64 seconds but
failed at 266.4 MiB; three reached 19.39 seconds but failed at 254.2 MiB. The
published topology therefore preserves most of the throughput gain with a
measured 204.5–206.9 MiB benchmark range and 211.3 MiB full-file peak.
The three WebM outputs shared SHA-256
`b192fb8b0cb3e4356b54ed242d0de5fbeb6a56f421381c426ca19321e0807e1f`;
they completed in 2,682.0–2,687.1 seconds, passed full native decode as VP8,
and produced a midpoint SSIM of 0.967634. A fixed 120-second benchmark improved
from 122.48 seconds on the old single-thread artifact to 26.29–27.44 seconds on
the final four-thread artifact while remaining below the same memory ceiling.
On the same controlled fixture, five codec threads took 26.608 seconds versus
26.820 seconds for four (a noise-level 0.8% change), while six took 26.769
seconds and produced a 267.3 MiB process-tree sample. Higher realtime
`cpu-used` values and fast-bilinear scaling produced byte-identical output with
no meaningful gain. The production core therefore keeps the faster proven
four-thread topology instead of adding workers or weakening quality for a
placebo improvement.
The separate VP9 core passed three runs per source with byte-repeatable output:
MKV completed in 329.00–330.04 seconds at 244.9 MiB worst incremental private
memory, OGV in 97.19–97.53 seconds at 224.1 MiB, and M2V in 68.34–69.32 seconds
at 223.4 MiB. Every output was independently probed as VP9 WebM, midpoint-SSIM
checked, and fully decoded. The 4-thread VP9 configuration improved the M2V
benchmark by 19.2%; limiting only high-resolution decoding to two threads kept
the MKV path below the 96 MiB Wasm ceiling while preserving four-thread encode.
The same core converted the final 147.1 MiB MP4 source in 14.80–15.36 seconds
at 237.1 MiB and MOV in 14.67–15.17 seconds at 236.8 MiB. Two rejected MP4
fixture topologies measured 254.5–268.5 MiB; the final 1,282-pixel source
exercises the core's two-thread high-resolution decoder while leaving all four
VP9 encoder threads active, cutting the passing profile by 17.4–31.4 MiB
without relaxing the 250 MiB process-tree limit or encode settings.
`npm run clean:benchmark-artifacts` removes that fixed project-local 120-second
fixture and its Chrome profile without deleting the compact measurements.
Native `ffprobe` validates structure and metadata; native FFmpeg traverses every
selected output packet. JSON, CSV, and HTML reports remain under the ignored
`outputs/reports/` folder. Multi-gigabyte output files and Chrome profiles are
deleted after validation.

Run the local checks:

```powershell
npm run lint
npx tsc --noEmit --incremental false
npm test
npm run test:browser
```

`npm test` builds the production application and runs the portable unit suite.
Every root `tests/*.test.mjs` file is portable by default. The explicit exceptions
in `tests/qualification-suites.json` are historical/private qualification checks
with original-workspace, byte-exact source, native-build, protected-original or
installed-browser prerequisites. They are not silently skipped or reported as
passed by the portable command. All 235 root unit files from the last inspected
successful hosted CI remain portable, including the updated worker lifecycle
audit. New production-importing tests cannot be moved into qualification by the
contract validator.

```powershell
npm run test:unit             # Portable units; build first for rendered-HTML tests
npm run test:qualification    # Explicit prerequisite-bound checks; missing inputs fail
npm run test:unit:all         # Complete union of both suites, not a reduced glob
npm run test:unit:inventory   # Every selected file and qualification prerequisite group
```

The runner uses two isolated test processes at a time, enforces hidden Windows
subprocesses (including Node's test children), and owns/cleans its repository-local
temporary runtime. Existing explicit optional-fixture skips remain reported as
skips, never passed coverage. Historical qualifiers must retain their actual
source/receipt hashes: Git's LF serialization is not interchangeable with the
CRLF bytes used in some recorded private experiments. Do not rewrite a historical
hash, downgrade the installed browser, copy `test.mkv` into CI, rebuild a rejected
experiment, or repeat an accepted multi-hour conversion merely to make an old
qualification test green. Reuse its verified archived preimages/artifacts only
within that evidence's real scope; qualify changed/current release behavior with
fresh appropriate tests. A portable-unit pass does not imply private qualification,
current-browser stress, network/privacy, browser conversion, engine reproduction
or full-project acceptance. Those remain separately required where applicable.

CI dispatch `portable-verify` runs npm-ci, the complete unit inventory, lint,
TypeScript, production build/portable units and privacy/offline browser tests.
It does not rerun the six conversion jobs or rebuild engines. A
`privacy-verify` dispatch builds and runs the complete privacy/offline and
release-package checks separately when the portable gate already passed. Use
`browser-matrix` to run those six jobs with independent validators without
rerunning portable verification or engine reproduction. `media-controls-verify`
selects just the settings and IVF input job: branded Chrome for audio/video
options and routing, headless Chromium for IVF. Its validators read a maximum
of 64 KiB per browser-to-validator transfer and remove the OPFS entry.
`verify-only` retains all seven verification/browser jobs; `all`, pushes to main
and pull requests retain the full configured gates. Use the focused dispatch
only when matching retained browser/engine evidence is appropriate, and report
its unselected jobs as unexecuted rather than passed.

These verification/browser jobs pin Node 24.7.0 and create a fresh short
`work/ci-*` runtime for temporary files, browser profiles, SDK logs and tool
caches. Cleanup checks the job/source and directory identity, removes only that
runtime, and disables Node compile caching for later GitHub post-actions so they
cannot recreate that compile cache. Compact browser results and failure artifacts expire after
one day. Conversion-test outputs still use their own `finally` cleanup; the
protected local `test.mkv` is never copied into hosted CI. All automated browsers
remain headless, and these selected jobs do not use Docker.

The committed extended TIFF fixtures are reproducible with native FFmpeg and
the pinned Python packages in `scripts/requirements-tiff-fixtures.txt`.
`npm run fixtures:images` regenerates the small correctness matrix;
`npm run fixtures:animated-transparent` regenerates the tiny deterministic APNG
and WebP fixtures used to verify GIF alpha, disposal, timing, and finite loops;
`npm run fixtures:tiff-stress` streams the large tiled fixture and its
independent PNG reference inside `fixtures/stress/images`.

### Check the existing large-video results without generating copies

The former `mkv-to-mp4` profiling examples targeted a withdrawn route.
Do not regenerate a 10 GiB fixture to repeat that test. Replay the
retained evidence for packet timing, repeat memory, MOV, M4A and the
separate VP8 re-encode instead. These commands run offline and do not
start a conversion or certify a different build:

```powershell
node --import ./scripts/lib/hidden-unit-subprocesses.mjs --test --test-reporter=spec tests/mkv-publication-hold.test.mjs tests/mkv-near10gb-complete-evidence.test.mjs tests/mkv-pipeline-comparison.test.mjs tests/mkv-hevc-mov-series.test.mjs tests/m4a-original-evidence.test.mjs tests/size-independent-memory-evidence.test.mjs tests/late-chromium-child.test.mjs
node scripts/report-late-chromium-child.mjs --check
```

For a changed engine, check [the route's prerequisites](REMAINING_WORK.md)
and use the dedicated Windows runner described below. Check disk space and
verify the original size and SHA-256 before and after the run. Require the
full browser tree, repeated jobs, independent validation and cleanup.

### Profile a category

Profile an implemented category sequentially. The runner generates fixtures
only inside this repository and removes the large fixtures, converted outputs,
and browser profiles whether the category passes, fails, or is interrupted:

```powershell
npm run profile:audio
npm run profile:images
npm run profile:gif-output
npm run profile:gif-output-static
npm run profile:webp-output
npm run profile:tiff
npm run profile:jxl
npm run profile:records
npm run profile:subtitles
npm run profile:archives
npm run profile:bzip2
npm run profile:xz
npm run profile:sevenzip
npm run profile:category -- archive-transcode
npm run profile:documents
npm run profile:ebooks
npm run profile:mov
npm run profile:mpeg-ts
npm run profile:flv
```

`scripts/memory-profile.mjs` records complete per-process private/RSS samples,
accessible page/worker heaps, Wasm memory, SharedArrayBuffer totals, buffers,
queue depth, worker count, storage estimates, throughput, output size, and
cleanup recovery. On Windows it now requires a separate read-only native
whole-tree observer at 100 ms as well as the slower CIM/realm diagnostics.
The primary peak is the greater actual simultaneous tree peak from either
sampler; per-process lifetime maxima are never summed. Unknown descendants
count in full, failed reads remain null, and queue overflow, sequence gaps,
observer failure or missing native conversion coverage fails the gate rather
than accepting CIM alone. An independent drain pump continues during browser
and independent-validator waits. The stable EARLY blank baseline is not
replaced, delayed to prewarm Chrome, or accepted from an unstable last reading.

For the published staged MP4-to-AVI regression, run `node scripts/recheck-mp4-to-avi.mjs`
on Windows with installed Chrome and the native validators. This regenerates
only the verified MP4 fixture in owned repository scratch, uses the same
profile checks without disabling browser services, and deletes the fixture,
browser profile, and outputs after validation. The [Chrome 159 receipt](evidence/2026-12-12-mp4-avi-normal-chrome-regression.json)
separates the three passing conversions from independently verified cleanup.

Native phase summaries retain exact private and RSS peak snapshots and their
process rows, counts, last readings and bounded unavailable examples. The
graph retains at most 4,096 one-second buckets; evicted graph history is
explicitly counted and never removes a phase peak. Identity/phase/transition
caps fail explicitly. This allows multi-hour profiling without collecting an
unbounded 100-ms timeline. Source-bound JSON, native peak CSV, ordinary CSV,
and dual-sampler HTML reports use a `stress-native-100ms` suffix. Older measured
reports remain historical evidence, not retroactively recertified fast-sampler
results. Instrumentation changes are not conversion speed improvements or
proof that observation has zero performance cost.

Failed runs retain compact reports for diagnosis but delete
the browser profile and converted payload. CI exercises small fixtures;
multi-gigabyte profiling is documented for a dedicated Windows runner with
installed stable Chrome and native FFmpeg. The profiler refuses an existing
profile directory instead of deleting a potentially live session; its own new
profile and observer compiler scratch are removed in finally. A pre-cleanup
failure report does not itself prove finally cleanup succeeded.

Future general-profiler runs also own a fresh `work/profile-runtime-*`
directory. Server, Chrome and independent validators inherit repository-local
TEMP/TMP/TMPDIR; Node compile-cache and Wrangler log defaults are confined there.
Finally cleanup attempts the profile, observer scratch and runtime directory
independently, even if one removal fails. It checks original directory identity
before deleting new runtime scratch and never sweeps older directories.
Real helper startup and injected caller-failure tests removed their generated
logs/update checks and left no new shared work entries. This is helper lifecycle
evidence, not another conversion/memory/speed certification; the passing
three-remux report remains bound to its original `b4c8db6` source. Historical
policy-blocked runtime leftovers remain explicitly inventoried and untouched.

Windows peak-capture work (2026-10-04) adds a private read-only persistent
100-ms OS observer in `scripts/lib/persistent-chromium-memory.mjs`. It uses
[Toolhelp32 process snapshots](https://learn.microsoft.com/en-us/windows/win32/api/tlhelp32/nf-tlhelp32-createtoolhelp32snapshot),
[GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes)
to guard process identity, and
[GetProcessMemoryInfo/PrivateUsage](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-process_memory_counters_ex)
for private committed bytes. Unknown descendants and observed orphans stay in
the total; failed snapshots remain null, and bounded-queue overflow fails.
The smoke command is `node scripts/test-persistent-memory-monitor.mjs`;
`node scripts/diagnose-fast-chromium-memory.mjs` is a 240-second blank-Chrome
control, not a conversion or an acceptance baseline. Both finally delete their
repository-local profile/compiler scratch. Retained evidence in
`evidence/persistent-chromium-memory-2026-10-04.json` includes a 264.441-MiB
short-lived unknown Chrome descendant and measured observer CPU/query cost.
Do not repeat the unchanged control. Integration into conversion stress gates
and measuring conversion perturbation remain open under A-09/M-04; this does
not recertify historical routes or promote private H264 support.

The private long H264 harness now enables parallel sampling explicitly with
`WITHIN_H264_NATIVE_MEMORY=1` alongside its uninstrumented startup-scaling
candidate. It keeps the original early CIM baseline and uses the greater
observed native/CIM peak, with contiguous acquisition-time native history,
null failures, a separate CSV and both curves in HTML. The identical 600-second
input produced a genuine, fully decoded 194,031,981-byte H264 output, but the
combined private-memory increase was **434.551 MiB** (CIM alone 417.715 MiB).
The exact tested configuration remains unsupported/private; this is not a
conversion-speed improvement or universal H264 impossibility claim. See
`evidence/h264-uninstrumented-direct-handle-native-100ms-2026-10-04.json`.
Input/output/profile/compiler scratch were removed and published engines
restored. Do not repeat the unchanged candidate; other profiler integrations
and the broader original codec/quality/legal gates remain open.

Both `npm run audit:public-evidence` and the CI command
`npm run audit:public-evidence:manifest` check the 405 published profiles
against [the evidence index](evidence/public-profile-evidence.json).
An original report that exists must match its SHA-256. A damaged, failed
or redirected file cannot fall back to its summary.

- [Portable measurements](evidence/public-stress-measurements.json.gz) retain
  numeric results and hashes from 388 local reports (1,167 runs).
  The current index uses 383 of them (1,152 runs); newer H.264
  timing and MKV audio-copy results supersede five reports. CI
  recalculates peak private memory above blank, conversion-only increase
  and cleanup above loaded idle. The earlier 64 MiB cleanup limits remain
  binding. Validation also checks repeated hashes, I/O and queue bounds.
  On the machine with the originals, replay the projection using
  `node scripts/collect-public-stress-measurements.mjs`.
- Eight committed reports cover 30 completed MKV saves including recovery,
  three direct H.264 → MP4 saves and 12 H.264 → WebM saves.
- For 15 profiles, the 17 original reports are unavailable here. The
  [session map](scripts/lib/public-stress-summaries.mjs) verifies separate
  retained records against the referenced hash, source size, run count and
  peak. These summaries do not reconstruct per-process readings.

This is a historical evidence check, not a fresh stress pass on this build.
`npm run evidence:public:write` verifies the proposed references before
writing the index. `npm run audit:engine-reproducibility` ensures that every
published engine directory has a reproducible build entry.

The isolated [MKV ISO package](public/engines/mkv-iso/build-manifest.json)
is built from the same FFmpeg 8.1.2 source archive, without the larger
engine's extra codec libraries. For a clean Linux build, activate
Emscripten 6.0.4 at emsdk commit
`224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f` and run
`npm run build:mkv-iso` from the repository root. The result goes to
`work/mkv-iso-nondocker-output` (must not already exist). The
[builder](scripts/build-mkv-iso-clock.mjs) and [source changes](scripts/lib/mkv-iso-clock-build.mjs)
provide the complete configure, patch, compile and relink steps.
The source archive checksum, license, component header and exact
JavaScript and Wasm hashes travel with the package. Rebuilds are
compared against committed Git blobs, not the current working copy.

For the [MKV audio package](public/engines/mkv-aac/build-manifest.json),
use that SDK on Linux and `npm run build:mkv-aac`. It writes to a new
`work/mkv-aac-nondocker-output` directory. The [relink recipe](scripts/build-mkv-aac.mjs)
and [specialization](scripts/lib/mkv-aac-native.mjs) use the same pinned
FFmpeg release with no decoders, encoders or network protocols.

For raw AVC to WebM, use the same SDK and `npm run build:avc-webm` on
Linux. The [recipe](media/ffmpeg/reproduce-avc-webm.sh) builds from pinned
FFmpeg and libvpx source into `work/avc-webm-nondocker-output`.

The manual CI `engine` input accepts `verify-only` for the production, privacy,
unit, and browser gates; `reproduce-only` executes all 15 checked-in engine
recipes without repeating those browser suites. Both paths avoid Docker. The default
`all` selection runs both sets of gates, while a named engine selects one
reproducibility check. Of those fifteen entries, fourteen
have native source recipes. The excluded `svg` directory copies the pinned resvg npm Wasm package.
That package-copy check cannot satisfy the original source-build requirement.
`node scripts/engine-reproducibility-manifest.mjs --check --require-source-builds`
is the strict source-completeness audit and currently fails explicitly on SVG.
The ordinary audit only checks complete recipe inventory. See
`evidence/2026-10-27-engine-source-provenance.json` for the October artifact hashes,
revalidated historical jobs and the remaining SVG lock/toolchain provenance gap.

The corrected partitioned hosted baseline is recorded in
`evidence/hosted-ci-audit-2026-08-28.json`. GitHub Actions run `33182400184`
passed the production build, lint, TypeScript, unit/evidence gates, 13 privacy
and offline cases, and all 871 conversion/validator cases split into 152 image,
484 media, and 235 streaming tests. The engine audit now covers declarations and
historical exact no-Docker artifact recipes for the then-11 published directories. The
all-engine job IDs, source inputs, output hashes, AVIF provenance diagnosis, and
cleanup are recorded in
`evidence/non-docker-all-engine-repro-2026-08-30.json`.
The integrated main-branch gate is GitHub Actions run
[`33252270830`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33252270830):
all seven jobs passed, including 871 browser conversions and both exact
no-Docker engine comparisons.
The final all-engine branch gate is run
[`33312105530`](https://github.com/tanishqbaweja/fileconverter/actions/runs/33312105530):
all 16 jobs passed, including 13/13 privacy/offline tests, all 871 browser
conversions, and exact clean no-Docker reproduction for every one of the 11
published engine directories. All failure-artifact uploads were skipped and the
run retains zero artifacts.

## Private MPEG-2 encoding investigation

Fresh MPEG-2 output is **not public yet**. The separate source-pinned,
non-Docker candidate compiled in run `37237343519` with fixed 32 MiB shared
Wasm and one codec thread. Three small production-Chrome tests passed: genuine
MPEG-4-to-MPEG-2 encoding into MP4/MKV and direct write rejection. Independent
validators confirmed 48 frames, unchanged compatible AAC packets, metadata,
chapters, timing and 0.992146 corresponding-frame SSIM. This does not prove
large-file memory, repeatability, controls, speed optimization or legal clearance.
See `evidence/mpeg2-encoder-small-browser-2026-10-04.json` and `REMAINING_WORK.md`.

Generated media were removed and production assets restored. A restoration/cache
cleanup race left a 7,972-byte repo-local cache whose deletion was policy-blocked;
it is recorded, not claimed removed. The ordering fix passed a separate
restoration-only cleanup smoke. Both hosted artifacts were deleted; only the
7.3 MB static private tool is retained for upcoming real large-file gates.

## Repository map

- `app/` — interface, runtime capability display, PWA registration, cleanup UI
- `lib/capability-registry.ts` — single source for formats and public matrix
- `workers/` — bounded media, compression, archive, subtitle, image, record, XML, ebook, and document
  transforms; FFmpeg bridge, destinations, and lifecycle
- `media/ffmpeg/`, `compression/bzip2/`, `compression/xz/`, and `compression/libarchive7z/` — reproducible native Wasm builds
- `public/engines/` — auditable generated engine artifacts
- `evidence/` — compact tracked indexes derived from retained local evidence
- `scripts/` — fixtures, validators, cleanup, process-tree memory reports
- `tests/browser/` — correctness, privacy, offline, and bounded-I/O tests
- `worker/` — production security headers and static application handler

## Licensing

Application code is project-owned. FFmpeg licensing depends on the exact
configured components; this version-3 build excludes GPL/nonfree switches and
is LGPL-3.0-or-later. LAME is LGPL-2.0-or-later, OpenCORE AMR is Apache-2.0 licensed, and libopus, libogg, libvorbis, libtheora, and libvpx are
BSD-3-Clause licensed, bzip2 carries its permissive upstream license, and the
linked liblzma core is 0BSD.
Deployers must still review FFmpeg's LGPL terms, the
bundled third-party notices, and any codec patent obligations applicable to
their jurisdiction and distribution model.
