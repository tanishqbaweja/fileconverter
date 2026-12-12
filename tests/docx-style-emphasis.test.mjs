import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { preDocxRunVertical } from "../scripts/lib/reviewed-docx-run-vertical.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";
import { strToU8, zipSync } from "fflate";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const built = await build({ entryPoints: ["workers/docx-html-conversion.ts"], bundle: true, write: false, format: "esm", platform: "browser" });
const { runDocxToHtml } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));
const style = (id, type, properties, base = "", extra = "") => `<w:style w:type="${type}" w:styleId="${id}" ${extra}>${base ? `<w:basedOn w:val="${base}"/>` : ""}<w:rPr>${properties}</w:rPr></w:style>`;
const run = (text, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t>${text}</w:t></w:r>`;
const paragraph = (runs, id = "") => `<w:p>${id ? `<w:pPr><w:pStyle w:val="${id}"/></w:pPr>` : ""}${runs}</w:p>`;
const tableStyle = (id, content, base = "", defaults = "") => `<w:style w:type="table" w:styleId="${id}" ${defaults}>${base ? `<w:basedOn w:val="${base}"/>` : ""}${content}</w:style>`;
async function convert(body, styles = "") {
  const rels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const parts = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": `<Relationships xmlns="${rels}"><Relationship Id="main" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="${rels}"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "word/styles.xml": `<w:styles xmlns:w="${WORD}">${styles}</w:styles>`,
    "word/document.xml": `<w:document xmlns:w="${WORD}"><w:body>${body}</w:body></w:document>`,
  };
  const file = new File([zipSync(Object.fromEntries(Object.entries(parts).map(([n, t]) => [n, strToU8(t)])), { level: 0 })], "styles.docx");
  assert.ok(file.size <= 131072); const chunks = [], warnings = []; let total = 0, pending = 0, peakPending = 0;
  await runDocxToHtml({ file, metrics: { inputBytes: 0 }, warn: w => warnings.push(w), assertActive() {}, progress() {},
    async write(chunk) { pending++; peakPending = Math.max(peakPending, pending); total += chunk.length; assert.ok(total <= 131072);
      chunks.push(Buffer.from(chunk)); await new Promise(resolve => setImmediate(resolve)); pending--; } });
  return { html: Buffer.concat(chunks).toString(), warnings, peakPending };
}

test("styled cell backgrounds inherit, clear explicitly, and do not read historical or foreign colors", async () => {
  const shade = rgb => `<w:shd w:val="clear" w:fill="${rgb}"/>`;
  const region = (key, property) => `<w:tblStylePr w:type="${key}"><w:tcPr>${property}</w:tcPr></w:tblStylePr>`;
  const styles = tableStyle("Base", `<w:tblPr>${shade("abcdef")}</w:tblPr>` + region("firstRow", shade("112233")), "", 'w:default="1"') +
    tableStyle("Child", region("firstRow", '<w:shd w:val="nil"/>') + region("wholeTable", shade("ff00ff")), "Base");
  const props = id => id ? `<w:tblPr><w:tblStyle w:val="${id}"/><w:tblLook w:val="0420"/><w:tblPrChange><w:tblPr>${shade("aaeeff")}</w:tblPr></w:tblPrChange></w:tblPr>` : "";
  const cells = (text, property = "") => `<w:tr><w:tc><w:tcPr>${property}</w:tcPr>${paragraph(run(text))}</w:tc></w:tr>`;
  const r = await convert(`<w:tbl>${props("Child")}${cells("clear")}${cells("base")}${cells("mask", '<w:cnfStyle w:val="100000000000"/>')}${cells("direct", shade("010204"))}</w:tbl>
    <w:tbl>${props("")}${cells("default header")}</w:tbl>`, styles);
  assert.match(r.html, /<td><p>clear<\/p>/);
  assert.match(r.html, /background-color:#abcdef"><p>base<\/p>/);
  assert.match(r.html, /<td><p>mask<\/p>/);
  assert.match(r.html, /background-color:#010204"><p>direct<\/p>/);
  assert.match(r.html, /background-color:#112233"><p>default header<\/p>/);
  assert.doesNotMatch(r.html, /#ff00ff|#aaeeff/);
  assert.ok(r.warnings.some(w => w.includes("Supported row/cell condition masks apply to solid fills")));
});

test("row and cell masks combine, named flags supersede the whole packed mask, and look can disable a corner", async () => {
  const reg = (name, rgb) => `<w:tblStylePr w:type="${name}"><w:tcPr><w:shd w:val="clear" w:fill="${rgb}"/></w:tcPr></w:tblStylePr>`;
  const styles = tableStyle("C", [["firstRow", "111111"], ["lastRow", "222222"], ["firstCol", "333333"], ["lastCol", "444444"],
    ["nwCell", "010101"], ["neCell", "020202"], ["swCell", "030303"], ["seCell", "040404"], ["band1Horz", "555555"], ["band2Horz", "666666"]]
    .map(([name, rgb]) => reg(name, rgb)).join(""));
  const props = (flags = "01e0") => `<w:tblPr><w:tblStyle w:val="C"/><w:tblLook w:val="${flags}"/></w:tblPr>`;
  const mask = attributes => `<w:cnfStyle ${attributes}/>`;
  const cell = (text, style = "") => `<w:tc>${style ? `<w:tcPr>${style}</w:tcPr>` : ""}${paragraph(run(text))}</w:tc>`;
  const row = (attrs, cells) => `<w:tr>${attrs ? `<w:trPr>${mask(attrs)}</w:trPr>` : ""}${cells.join("")}</w:tr>`;
  const output = await convert(`<w:tbl>${props()}` +
    row('w:val="100000000000"', [cell("Northwest", mask('w:val="001000000100"')), cell("Northeast", mask('w:lastColumn="1" w:firstRowLastColumn="true" w:val="invalid"'))]) +
    row('w:val="010000000000"', [cell("Southwest", mask('w:val="001000000001"')), cell("Southeast", mask('w:val="000100000010"'))]) +
    `</w:tbl><w:tbl>${props("0060")}` +
    row('w:firstRow="false" w:val="100000000000"', [cell("Disabled east", mask('w:firstRowLastColumn="1" w:lastColumn="1"'))]) +
    row("", [cell("Band resumes")]) + "</w:tbl>", styles);
  assert.match(output.html, /background-color:#010101"><p>Northwest/);
  assert.match(output.html, /background-color:#020202"><p>Northeast/);
  assert.match(output.html, /background-color:#030303"><p>Southwest/);
  assert.match(output.html, /background-color:#040404"><p>Southeast/);
  assert.match(output.html, /<td><p>Disabled east/);
  assert.match(output.html, /background-color:#666666"><p>Band resumes|--within-docx-row:#666666;--within-docx-last-row:#222222"><p>Band resumes/);
  assert.equal(output.peakPending, 1);
});

test("malformed and duplicate live table masks fail closed; history and foreign elements do not change shading", async () => {
  const body = props => `<w:tbl><w:tr><w:tc><w:tcPr>${props}</w:tcPr>${paragraph(run("Keep"))}</w:tc></w:tr></w:tbl>`;
  for (const [markup, reason] of [
    ['<w:cnfStyle w:val="10000000000"/>', /12 binary digits/],
    ['<w:cnfStyle w:firstRow="url(bad)"/>', /on\/off/],
    ['<w:cnfStyle/><w:cnfStyle/>', /conditions.*repeated/],
    ['<w:cnfStyle xmlns:w2="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w2:firstRow="1" w:firstRow="0"/>', /repeated expanded XML attributes/],
  ]) await assert.rejects(convert(body(markup)), reason);
  const result = await convert(body('<x:cnfStyle xmlns:x="urn:fake" w:val="invalid"/><w:tcPrChange><w:tcPr><w:cnfStyle w:val="invalid"/></w:tcPr></w:tcPrChange>'));
  assert.match(result.html, /<td><p>Keep<\/p>\s*<\/td>/);
});

test("columns count grid spans, band widths inherit, and named look flags override the packed value", async () => {
  const shade = color => `<w:shd w:val="clear" w:fill="${color}"/>`;
  const part = (key, rgb) => `<w:tblStylePr w:type="${key}"><w:tcPr>${shade(rgb)}</w:tcPr></w:tblStylePr>`;
  const styles = tableStyle("Base", "<w:tblPr><w:tblStyleColBandSize w:val=\"2\"/></w:tblPr>" +
    part("firstCol", "aabbcc") + part("band1Vert", "010203") + part("band2Vert", "eeddcc") + part("lastCol", "780011")) +
    tableStyle("Child", "", "Base");
  const cells = Array.from({ length: 5 }, (_, n) => `<w:tc>${n === 1 ? '<w:tcPr><w:gridSpan w:val="2"/></w:tcPr>' : ""}${paragraph(run(String(n)))}</w:tc>`);
  const r = await convert('<w:tbl><w:tblPr><w:tblStyle w:val="Child"/><w:tblLook w:val="0600" w:firstColumn="1" w:lastColumn="1" w:noHBand="1"/></w:tblPr>' +
    `<w:tblGrid>${"<w:gridCol/>".repeat(6)}</w:tblGrid><w:tr>${cells.join("")}</w:tr></w:tbl>`, styles);
  assert.deepEqual([...r.html.matchAll(/<td[^>]*background-color:(#[\da-f]+)"><p>(\d)/g)].map(m => m.slice(1)),
    [["#aabbcc", "0"], ["#010203", "1"], ["#eeddcc", "2"], ["#eeddcc", "3"], ["#780011", "4"]]);
});

test("a selected cyclic table style fails closed rather than accumulating style state", async () => {
  const body = '<w:tbl><w:tblPr><w:tblStyle w:val="A"/></w:tblPr><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
  await assert.rejects(convert(body, tableStyle("A", "", "B") + tableStyle("B", "", "A")), /table style inheritance is cyclic/);
});
test("paragraph/character style chains preserve bold/italic/underline/strike with direct overrides and strict backpressure", async () => {
  const styles = style("P", "paragraph", "<w:b/>") + style("P2", "paragraph", "<w:i/>", "P") +
    style("C", "character", '<w:u w:val="single"/><w:strike/>') + style("C2", "character", "<w:i/>", "C");
  const r = await convert(paragraph(run("Inherited", '<w:rStyle w:val="C"/>') +
    run("Direct", '<w:rStyle w:val="C"/><w:b w:val="false"/><w:i w:val="false"/><w:u w:val="none"/><w:strike w:val="false"/>'), "P2"), styles);
  assert.match(r.html, /<p><strong><em><u><s>Inherited<\/s><\/u><\/em><\/strong>Direct<\/p>/); assert.equal(r.peakPending, 1);
});
test("true style toggles compose across both chains; false style toggles leave inherited state, direct true sets rather than toggles", async () => {
  const styles = style("P", "paragraph", "<w:b/><w:strike/>") + style("P2", "paragraph", '<w:b w:val="false"/><w:strike/>', "P") +
    style("C", "character", "<w:b/><w:i/>") + style("C2", "character", "<w:i/>", "C");
  const r = await convert(paragraph(run("Toggled", '<w:rStyle w:val="C2"/>') + run("Direct", '<w:rStyle w:val="C2"/><w:b/>'), "P2"), styles);
  assert.match(r.html, /<p>Toggled<strong>Direct<\/strong><\/p>/);
  assert.match((await convert(paragraph(run("Parent"), "P"), styles)).html, /<strong><s>Parent<\/s><\/strong>/);
});
test("underline is absolute at each style level, direct none overrides it; patterns normalize without copying attributes", async () => {
  const styles = style("P", "paragraph", '<w:u w:val="double" w:color="FF0000"/>') + style("C", "character", '<w:u w:val="none"/>');
  const r = await convert(paragraph(run("Paragraph") + run("Character", '<w:rStyle w:val="C"/>') + run("Direct", '<w:u w:val="none"/>'), "P"), styles);
  assert.match(r.html, /<p><u>Paragraph<\/u>CharacterDirect<\/p>/); assert.doesNotMatch(r.html, /FF0000/);
  assert.ok(r.warnings.some(w => w.includes("normalized to a single underline")));
  await assert.rejects(convert(paragraph(run("x", '<w:u w:val="not-a-pattern"/>'))), /underline/);
});
test("character chains do not inherit a paragraph base, and each job gets independent bounded style state", async () => {
  const styles = style("P", "paragraph", "<w:b/>") + style("C", "character", "<w:i/>", "P");
  assert.match((await convert(paragraph(run("One", '<w:rStyle w:val="C"/>')), styles)).html, /<p><em>One<\/em><\/p>/);
  assert.match((await convert(paragraph(run("Two")))).html, /<p>Two<\/p>/);
  for (const value of ["", "x".repeat(257)]) await assert.rejects(convert(paragraph(run("bad", `<w:rStyle w:val="${value}"/>`))), /reference/);
});
test("document run defaults and default paragraph style apply; character default alone is not implicitly applied", async () => {
  const styles = '<w:docDefaults><w:rPrDefault><w:rPr><w:i/><w:u w:val="single"/></w:rPr></w:rPrDefault></w:docDefaults>' +
    style("P", "paragraph", "<w:b/>", "", 'w:default="1"') + style("C", "character", "<w:strike/>", "", 'w:default="1"');
  const r = await convert(paragraph(run("Default")), styles);
  assert.match(r.html, /<p><strong><em><u>Default<\/u><\/em><\/strong><\/p>/); assert.doesNotMatch(r.html, /<s>/);
});
test("missing or wrong-type character style is ignored, paragraph style fallback is shared with outlines; warnings stay bounded", async () => {
  const styles = style("P", "paragraph", "<w:b/>", "", 'w:default="1"') + style("C", "character", "<w:i/>");
  const r = await convert(paragraph(run("A", '<w:rStyle w:val="P"/>') + run("B", '<w:rStyle w:val="missing"/>'), "C"), styles);
  assert.match(r.html, /<p><strong>A<\/strong><strong>B<\/strong><\/p>/);
  assert.ok(r.warnings.filter(w => /referenced.*style.*missing|another type/.test(w)).length <= 2);
});
test("style emphasis cannot be injected from paragraph marks, change history or foreign namespaces", async () => {
  const styles = style("P", "paragraph", '<w:rPrChange><w:rPr><w:b/></w:rPr></w:rPrChange><x:b xmlns:x="urn:foreign"/>');
  const r = await convert('<w:p><w:pPr><w:pStyle w:val="P"/><w:rPr><w:b/></w:rPr></w:pPr>' + run("Plain") + '</w:p>', styles);
  assert.match(r.html, /<p>Plain<\/p>/);
});
test("character inheritance cycles and cached parent-first chains beyond64 levels fail closed", async () => {
  await assert.rejects(convert(paragraph(run("x", '<w:rStyle w:val="A"/>')), style("A", "character", "", "B") + style("B", "character", "", "A")), /cyclic|64 levels/);
  const chain = count => Array.from({ length: count }, (_, n) => style("C" + n, "character", n ? "" : "<w:b/>", n ? "C" + (n - 1) : "")).join("");
  assert.match((await convert(paragraph(run("Allowed", '<w:rStyle w:val="C63"/>')), chain(64))).html, /<strong>Allowed<\/strong>/);
  await assert.rejects(convert(paragraph(run("x", '<w:rStyle w:val="C64"/>')), chain(65)), /64 levels/);
});
test("style/direct emphasis and character references reject ambiguous duplicates, invalid values and late properties", async () => {
  for (const [body, styles, message] of [
    [paragraph(run("x")), style("P", "paragraph", "<w:b/><w:b/>"), /repeats/],
    [paragraph(run("x")), style("P", "paragraph", '<w:b w:val="bogus"/>'), /on\/off/],
    [paragraph(run("x", '<w:rStyle w:val="A"/><w:rStyle w:val="B"/>')), "", /reference.*repeated/],
    [paragraph(run("x", "<w:b/><w:b/>")), "", /repeats/],
    ['<w:p><w:r><w:rPr/><w:rPr/><w:t>x</w:t></w:r></w:p>', "", /once/],
    ['<w:p><w:r><w:t/><w:rPr><w:b/></w:rPr></w:r></w:p>', "", /precede/],
  ]) await assert.rejects(convert(body, styles), message);
});

const vertical = value => `<w:vertAlign w:val="${value}"/>`;
const character = id => `<w:rStyle w:val="${id}"/>`;
const highlight = value => `<w:highlight w:val="${value}"/>`;

test("fixed Word highlighting cascades from defaults and both style chains; explicit clears leave neighbor runs intact", async () => {
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr>${highlight("yellow")}</w:rPr></w:rPrDefault></w:docDefaults>`;
  const styles = defaults + style("P", "paragraph", highlight("darkBlue")) + style("P2", "paragraph", "", "P") +
    style("C", "character", highlight("lightGray") + '<w:color w:val="123456"/><w:b/>') + style("C2", "character", "", "C") +
    style("Clear", "character", highlight("none"), "C");
  const r = await convert(paragraph(run("Default")) + paragraph(run("Paragraph") + run("Character &amp; 😀", character("C2")) +
    run("Direct", character("C2") + highlight("darkYellow")) + run("Clear direct", highlight("none")) +
    run("Clear style", character("Clear")) + run("Next"), "P2"), styles);
  assert.match(r.html, /<p><span style="background-color:#ffff00">Default<\/span><\/p>/);
  assert.match(r.html, /<p><span style="background-color:#000080">Paragraph<\/span><span style="color:#123456;background-color:#c0c0c0"><strong>Character &amp; 😀<\/strong><\/span><span style="color:#123456;background-color:#808000"><strong>Direct<\/strong><\/span>Clear direct<span style="color:#123456"><strong>Clear style<\/strong><\/span><span style="background-color:#000080">Next<\/span><\/p>/);
  assert.equal(r.peakPending, 1);
});

test("highlighting cannot come from revision history, paragraph marks, foreign namespaces or arbitrary CSS", async () => {
  const fake = '<f:highlight xmlns:f="urn:fake" w:val="red"/>' + `<w:rPrChange><w:rPr>${highlight("blue")}</w:rPr></w:rPrChange>`;
  const body = `<w:p><w:pPr><w:pStyle w:val="P"/><w:rPr>${highlight("red")}</w:rPr></w:pPr>` + run("Plain", fake) + "</w:p>";
  assert.match((await convert(body, style("P", "paragraph", fake))).html, /<p>Plain<\/p>/);
  for (const props of ['<w:highlight/>', highlight("__proto__"), highlight("red;background-image:url(https://bad.invalid)"),
    highlight("yellow") + highlight("none")]) {
    await assert.rejects(convert(paragraph(run("direct", props))), /highlighting/);
    await assert.rejects(convert(paragraph(run("styled"), "P"), style("P", "paragraph", props)), /highlighting/);
    await assert.rejects(convert(paragraph(run("default")), `<w:docDefaults><w:rPrDefault><w:rPr>${props}</w:rPr></w:rPrDefault></w:docDefaults>`), /highlighting/);
  }
});

test("superscript/subscript cascade over defaults and explicit baseline resets without leaking to neighbors", async () => {
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr>${vertical("superscript")}</w:rPr></w:rPrDefault></w:docDefaults>`;
  const styles = defaults + style("Normal", "paragraph", vertical("subscript"), "", 'w:default="1"') +
    style("P", "paragraph", vertical("baseline")) + style("DerivedP", "paragraph", "", "P") + style("Bare", "paragraph", "") +
    style("C", "character", vertical("superscript") + '<w:color w:val="112233"/><w:b/>') + style("DerivedC", "character", "", "C") +
    style("Reset", "character", vertical("baseline"), "C") + style("Ignored", "character", vertical("subscript"), "", 'w:default="1"');
  const body = paragraph(run("Default") + run(" Reset ", vertical("baseline")) + run("Default again")) +
    paragraph(run("Paragraph reset") + run("x &amp; y 😀", character("DerivedC")) +
      run("Character reset", character("Reset")) + run("Forced", character("C") + vertical("subscript")), "DerivedP") +
    paragraph(run("Document default"), "Bare");
  const r = await convert(body, styles);
  assert.match(r.html, /<p><sub>Default<\/sub> Reset <sub>Default again<\/sub><\/p>/);
  assert.match(r.html, /<p>Paragraph reset<span style="color:#112233"><strong><sup>x &amp; y 😀<\/sup><\/strong><\/span><span style="color:#112233"><strong>Character reset<\/strong><\/span><span style="color:#112233"><strong><sub>Forced<\/sub><\/strong><\/span><\/p>/i);
  assert.match(r.html, /<p><sup>Document default<\/sup><\/p>/);
  assert.ok(r.warnings.some(warning => warning.includes("custom raised/lowered")));
  assert.equal(r.peakPending, 1);
});

test("vertical formatting from change history, foreign namespaces and paragraph marks is never interpreted", async () => {
  const fake = '<f:vertAlign xmlns:f="urn:fake" w:val="superscript"/>' + `<w:rPrChange><w:rPr>${vertical("subscript")}</w:rPr></w:rPrChange>`;
  const body = `<w:p><w:pPr><w:pStyle w:val="P"/><w:rPr>${vertical("subscript")}</w:rPr></w:pPr>` +
    run("Plain", fake + '<w:position w:val="24"/>') + "</w:p>";
  const r = await convert(body, style("P", "paragraph", fake));
  assert.match(r.html, /<p>Plain<\/p>/);
  assert.doesNotMatch(r.html.split("<body>")[1], /<su[bp]>|vertical-align/);
});

test("active vertical properties require known values and reject duplicates at their own level", async () => {
  for (const props of [vertical("lift"), '<w:vertAlign/>', vertical("baseline") + vertical("subscript")]) {
    await assert.rejects(convert(paragraph(run("direct", props))), /vertical alignment/);
    await assert.rejects(convert(paragraph(run("styled"), "P"), style("P", "paragraph", props)), /vertical alignment/);
    await assert.rejects(convert(paragraph(run("default")), `<w:docDefaults><w:rPrDefault><w:rPr>${props}</w:rPr></w:rPrDefault></w:docDefaults>`), /vertical alignment/);
  }
});

test("historical DOCX proof maps only exact reviewed run-vertical changes", async () => {
  for (const file of ["workers/docx-html-conversion.ts", "workers/docx-outline.ts", "lib/capability-registry.ts"]) {
    const reviewed = readArchivedGitSource("20f1dc8e924c231019987aa2b5dbcab4417c7c99", file);
    const archived = preDocxRunVertical(file, reviewed);
    assert.notDeepEqual(reviewed, archived);
    assert.deepEqual(archived, readArchivedGitSource("929e822bf33dafd3add4b273dbc9af987cd1499d", file));
    assert.equal(preDocxRunVertical(file, archived), archived);
    for (const input of [reviewed, await readFile(file)]) {
      const unknown = Buffer.concat([input, Buffer.from("\n// unknown change\n")]);
      assert.equal(preDocxRunVertical(file, unknown), unknown);
    }
  }
});

const shade = (value, attrs = "") => `<w:shd w:val="${value}" ${attrs}/>`;

test("run shading inherits, highlights override it, and explicit highlighter and shading clears are independent", async () => {
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr>${shade("clear", 'w:fill="F0CCaa"')}</w:rPr></w:rPrDefault></w:docDefaults>`;
  const styles = defaults + style("P", "paragraph", shade("clear", 'w:fill="447788" w:color="FFFFFF"')) +
    style("C", "character", shade("solid", 'w:fill="BADBAD" w:color="11AA33"') + '<w:highlight w:val="cyan"/>') +
    style("C2", "character", "", "C");
  const result = await convert(paragraph(run("Default")) + paragraph(run("Paragraph") +
    run("Highlighted", character("C2")) +
    run("Revealed", character("C2") + '<w:highlight w:val="none"/>') +
    run("Cleared", shade("nil")) +
    run("Automatic", shade("clear", 'w:fill="auto"')), "P"), styles);
  assert.match(result.html, /<p><span style="background-color:#f0ccaa">Default<\/span><\/p>/);
  assert.match(result.html, /<span style="background-color:#447788">Paragraph<\/span><span style="background-color:#00ffff">Highlighted<\/span>/);
  assert.match(result.html, /<span style="background-color:#11aa33">Revealed<\/span>ClearedAutomatic<\/p>/);
  assert.doesNotMatch(result.html, /#badbad|background-color:CanvasText/);
  assert.equal(result.peakPending, 1);
});

test("unsupported shading omits the background safely without inheriting a wrong fill or activating source text", async () => {
  const styles = style("P", "paragraph", shade("clear", 'w:fill="123456"'));
  const bad = shade("clear", 'w:fill="123456;background-image:url(https://bad.invalid)"');
  const pattern = shade("pct20", 'w:color="FF0000" w:fill="FFFF00"');
  const foreign = '<other:shd xmlns:other="urn:foreign" other:fill="445566"/>';
  const r = await convert(paragraph(run("Known", shade("clear", 'w:fill="ABCDEF" w:themeFill="accent6"')) +
    run("Not a CSS declaration", bad) + run("Not a solid fill", pattern) + run("Foreign", foreign) +
    run("Unresolved foreground", '<w:color w:val="auto" w:themeColor="accent6"/>'), "P"), styles);
  assert.match(r.html, /<span style="background-color:#abcdef">Known<\/span>Not a CSS declarationNot a solid fill<span style="background-color:#123456">Foreign<\/span>/);
  assert.doesNotMatch(r.html, /bad\.invalid|background-image|#ffff00/);
  assert.equal(r.warnings.filter(w => w.startsWith("Some patterned or malformed DOCX shading")).length, 1);
  assert.equal(r.warnings.filter(w => w.startsWith("A DOCX shading theme color could not be resolved")).length, 1);
  assert.ok(r.warnings.slice(-8).some(w => w.includes("Legacy horizontal merges")));
  assert.ok(r.warnings.slice(-8).some(w => w.includes("Exact Word font metrics") && w.includes("Highlighting takes precedence")));
  await assert.rejects(convert(paragraph(run("duplicated", shade("nil") + shade("nil"))), styles), /repeats its shading/);
  await assert.rejects(convert(paragraph(run("styled"), "D"), style("D", "paragraph", shade("nil") + shade("nil"))), /repeats run shading/);
});

test("paragraph shading lives on the block and does not affect run backgrounds or leak to neighboring blocks", async () => {
  const defaults = `<w:docDefaults><w:pPrDefault><w:pPr>${shade("clear", 'w:fill="FFEEDD"')}</w:pPr></w:pPrDefault></w:docDefaults>`;
  const styles = defaults + `<w:style w:type="paragraph" w:styleId="P"><w:pPr>${shade("clear", 'w:fill="339966"')}</w:pPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="Child"><w:basedOn w:val="P"/></w:style>';
  const propertyParagraph = (properties, content) => `<w:p><w:pPr>${properties}</w:pPr>${content}</w:p>`;
  const r = await convert(paragraph(run("Default")) + paragraph(run("Inherited"), "Child") +
    propertyParagraph('<w:outlineLvl w:val="0"/><w:jc w:val="center"/>' + shade("solid", 'w:color="123ABC" w:fill="FEDCBA"'), run("Heading", shade("clear", 'w:fill="443322"'))) +
    propertyParagraph(shade("nil"), run("Cleared")) +
    propertyParagraph(shade("pct20", 'w:fill="F1F1FF"'), run("Pattern omitted")) +
    propertyParagraph(shade("clear", 'w:fill="112233&quot;;background:url(https://example.invalid/x)"'), run("Unsafe omitted")) +
    paragraph(run("Next paragraph")), styles);
  assert.match(r.html, /<p style="background-color:#ffeedd">Default<\/p>/);
  assert.match(r.html, /<p style="background-color:#339966">Inherited<\/p>/);
  assert.match(r.html, /<h1 style="white-space:pre-wrap;text-align:center;background-color:#123abc"><span style="background-color:#443322">Heading<\/span><\/h1>/);
  for (const text of ["Cleared", "Pattern omitted", "Unsafe omitted"]) assert.ok(r.html.includes(`<p>${text}</p>`));
  assert.match(r.html, /<p style="background-color:#ffeedd">Next paragraph<\/p>/);
  assert.doesNotMatch(r.html, /#fedcba|#f1f1ff|example\.invalid/);
  assert.equal(r.warnings.filter(w => w.startsWith("Some patterned or malformed DOCX shading")).length, 1);
  await assert.rejects(convert(propertyParagraph(shade("nil") + shade("nil"), run("Duplicate")), styles), /repeats its shading/);
  await assert.rejects(convert(paragraph(run("Duplicate"), "D"),
    `<w:style w:type="paragraph" w:styleId="D"><w:pPr>${shade("nil")}${shade("nil")}</w:pPr></w:style>`), /repeats paragraph shading/);
});
