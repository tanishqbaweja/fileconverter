"""Generate a finite Word package and independently validate its HTML; never convert it."""

import codecs
import hashlib
from html import escape
from html.parser import HTMLParser
from io import BytesIO
import json
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

PAYLOAD = "Color payload 色 😀 & <safe> " * 7000
# Independent expected (text, foreground, strong) segments in document order.
EXPECTED = (
    (("Default α", "#112233", False),),
    (("Inherited paragraph", "#225544", False), ("Character style", "#884422", True),
     ("Direct override", "#aa0033", True), ("Automatic", "CanvasText", False)),
    (("Theme wins over stale RGB", "#4f81bd", False), ("Mapped text1", "#808080", False),
     ("Saved system RGB", "#101820", False), ("Theme shade", "#404040", False)),
    (("Theme tint takes precedence", "#95b3d7", False), ("Unsupported theme RGB fallback", "#2468ac", False),
     ("Unsupported theme without RGB", "CanvasText", False)),
    ((PAYLOAD, "#124578", False),),
    (("After the payload", "#112233", False),),
)
SEMANTIC_CASES = sum(map(len, EXPECTED))
TAIL = "After the payload שלום 123 English"
ALIGNED_EXPECTED = EXPECTED[:-1] + (((TAIL, "#112233", False),),)
# Expected structure and canonical CSS, checked for every paragraph including
# the long payload and its tail. These expectations are not read from the ZIP.
ALIGNMENT = (
    ("p", "text-align:center"),
    ("p", "text-align:right"),
    ("p", "text-align:left"),
    ("h1", "white-space:pre-wrap;text-align:justify"),
    ("p", "text-align:right"),
    ("p", None),
)
# This semantic matrix is independent of the authored style chains below.
VERTICAL = (("sup",), ("sub", "sup", None, "sub"), ("sup", "sub", None, "sup"),
            ("sup", "sub", "sup"), ("sup",), (None,))
HIGHLIGHTS = (("#ffff00",), ("#008080", "#00ff00", "#ff0000", None),
              ("#ffff00", "#ffff00", "#c0c0c0", "#ffff00"), ("#808000", "#ffff00", "#ffff00"), ("#000080",), (None,))
SHADING = (("#fedcba",), ("#ddeeff", "#bbaacc", "#ff0000", "#95b3d7"),
           ("#4f81bd", "#808080", None, "#404040"), ("#95b3d7", "#cadedf", None), ("#aaee55",), (None,))
PARAGRAPH_SHADING_LAYOUT = (
    ("p", "text-align:center;background-color:#95b3d7"),
    ("p", "text-align:right;background-color:#e1edff"),
    ("p", "text-align:left"),
    ("h1", "white-space:pre-wrap;text-align:justify;background-color:#cee0ff"),
    ("p", "text-align:right"),
    ("p", "background-color:#95b3d7"),
)


def generate(file, aligned=False, vertical=False, highlighting=False, shading=False, paragraph_shading=False):
    import docx
    from docx.enum.style import WD_STYLE_TYPE
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.opc.constants import RELATIONSHIP_TYPE as RT
    from docx.oxml import OxmlElement, parse_xml
    from docx.oxml.ns import qn
    from docx.shared import RGBColor
    from lxml import etree
    assert docx.__version__ == "1.2.0"
    document = docx.Document()
    defaults = document.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))

    def color(rpr, **attrs):
        element = OxmlElement("w:color")
        for key, val in attrs.items():
            element.set(qn("w:" + key), val)
        rpr.append(element)

    color(defaults, val="112233")
    normal = document.styles["Normal"]
    base = document.styles.add_style("Qualification paragraph base", WD_STYLE_TYPE.PARAGRAPH)
    base.base_style = normal
    base.font.color.rgb = RGBColor.from_string("225544")
    paragraph_style = document.styles.add_style("Qualification paragraph child", WD_STYLE_TYPE.PARAGRAPH)
    paragraph_style.base_style = base
    strong = document.styles.add_style("Qualification character base", WD_STYLE_TYPE.CHARACTER)
    strong.font.color.rgb = RGBColor.from_string("884422")
    strong.font.bold = True
    character_style = document.styles.add_style("Qualification character child", WD_STYLE_TYPE.CHARACTER)
    character_style.base_style = strong

    theme = document.part.part_related_by(RT.THEME)
    theme_xml = parse_xml(theme.blob)
    ns = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    scheme = theme_xml.find(ns + "themeElements").find(ns + "clrScheme")
    scheme.find(ns + "accent1")[0].set("val", "4F81BD")
    scheme.find(ns + "accent2")[0].set("val", "808080")
    scheme.find(ns + "dk1")[0].set("lastClr", "101820")
    slot = scheme.find(ns + "accent6")
    slot.remove(slot[0])
    etree.SubElement(slot, ns + "prstClr", val="orange")
    theme._blob = etree.tostring(theme_xml, encoding="UTF-8", xml_declaration=True, standalone=True)
    settings = document.settings.element
    mapping = settings.find(qn("w:clrSchemeMapping"))
    if mapping is None:
        mapping = OxmlElement("w:clrSchemeMapping")
        settings.append(mapping)
    mapping.set(qn("w:t1"), "accent2")

    document.add_paragraph("Default α")
    p = document.add_paragraph(style=paragraph_style)
    p.add_run("Inherited paragraph")
    p.add_run("Character style", style=character_style)
    p.add_run("Direct override", style=character_style).font.color.rgb = RGBColor.from_string("AA0033")
    color(p.add_run("Automatic")._r.get_or_add_rPr(), val="auto")
    p = document.add_paragraph()
    color(p.add_run("Theme wins over stale RGB")._r.get_or_add_rPr(), val="FFFFFF", themeColor="accent1")
    color(p.add_run("Mapped text1")._r.get_or_add_rPr(), val="FFFFFF", themeColor="text1")
    color(p.add_run("Saved system RGB")._r.get_or_add_rPr(), val="FFFFFF", themeColor="dark1")
    color(p.add_run("Theme shade")._r.get_or_add_rPr(), val="FFFFFF", themeColor="accent2", themeShade="80")
    p = document.add_paragraph()
    color(p.add_run("Theme tint takes precedence")._r.get_or_add_rPr(), val="FFFFFF", themeColor="accent1", themeShade="00", themeTint="99")
    color(p.add_run("Unsupported theme RGB fallback")._r.get_or_add_rPr(), val="2468AC", themeColor="accent6")
    color(p.add_run("Unsupported theme without RGB")._r.get_or_add_rPr(), val="auto", themeColor="accent6")
    document.add_paragraph().add_run(PAYLOAD).font.color.rgb = RGBColor.from_string("124578")
    document.add_paragraph(TAIL if aligned else "After the payload")
    if highlighting:
        def mark(rpr, value):
            rpr.get_or_add_highlight().set(qn("w:val"), value)
        paragraphs = document.paragraphs
        mark(defaults, "yellow")
        mark(base.element.get_or_add_rPr(), "darkCyan")
        mark(strong.element.get_or_add_rPr(), "green")
        for p, r, value in ((1, 2, "red"), (1, 3, "none"), (2, 2, "lightGray"),
                            (3, 0, "darkYellow"), (4, 0, "darkBlue"), (5, 0, "none")):
            mark(paragraphs[p].runs[r]._r.get_or_add_rPr(), value)
    if shading:
        def shade(rpr, val="clear", **attrs):
            element = OxmlElement("w:shd")
            element.set(qn("w:val"), val)
            for key, value in attrs.items():
                element.set(qn("w:" + key), value)
            rpr.append(element)
        paragraphs = document.paragraphs
        shade(defaults, fill="FEDCBA")
        shade(base.element.get_or_add_rPr(), fill="DDEEFF")
        shade(strong.element.get_or_add_rPr(), "solid", color="BBAACC", fill="401020")
        for n in (2, 3):
            run = paragraphs[1].runs[n]
            run._r.get_or_add_rPr().get_or_add_highlight().set(qn("w:val"), "red" if n == 2 else "none")
            shade(run._r.rPr, fill="019BCA", themeFill="accent1", themeFillTint="99")
        for index, attrs in enumerate((
                {"fill": "111111", "themeFill": "accent1"},
                {"fill": "ABCDEF", "themeFill": "text1"},
                {"val": "pct20", "color": "000000", "fill": "FF8822"},
                {"val": "solid", "color": "EEEEEE", "themeColor": "accent2", "themeShade": "80", "fill": "FFFF00"})):
            shade(paragraphs[2].runs[index]._r.get_or_add_rPr(), **attrs)
        shade(paragraphs[3].runs[0]._r.get_or_add_rPr(), fill="112233", themeFill="accent1", themeFillTint="99", themeFillShade="00")
        shade(paragraphs[3].runs[1]._r.get_or_add_rPr(), fill="CADEDF", themeFill="accent6")
        shade(paragraphs[3].runs[2]._r.get_or_add_rPr(), fill="auto", themeFill="accent6")
        shade(paragraphs[4].runs[0]._r.get_or_add_rPr(), fill="AAEE55")
        shade(paragraphs[5].runs[0]._r.get_or_add_rPr(), "nil")
    if aligned:
        def property_element(properties, tag, value=None):
            el = OxmlElement("w:" + tag)
            if value is not None:
                el.set(qn("w:val"), value)
            properties.append(el)
        default_paragraph = document.styles.element.find(qn("w:docDefaults")).find(qn("w:pPrDefault")).find(qn("w:pPr"))
        property_element(default_paragraph, "jc", "center")
        base.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        paragraphs = document.paragraphs
        edges = paragraphs[2]._p.get_or_add_pPr()
        property_element(edges, "bidi")
        property_element(edges, "jc", "end")
        paragraphs[3].alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        property_element(paragraphs[3]._p.pPr, "outlineLvl", "0")
        paragraphs[4].alignment = WD_ALIGN_PARAGRAPH.RIGHT
        paragraphs[5].alignment = WD_ALIGN_PARAGRAPH.DISTRIBUTE
    if paragraph_shading:
        shade(default_paragraph, fill="808080", themeFill="accent1", themeFillTint="99")
        shade(base.element.get_or_add_pPr(), fill="E1EDFF")
        shade(paragraphs[2]._p.get_or_add_pPr(), "nil")
        shade(paragraphs[3]._p.get_or_add_pPr(), "solid", color="CEE0FF", fill="353535")
        shade(paragraphs[4]._p.get_or_add_pPr(), "pct20", color="999999", fill="556677")
    if vertical:
        def baseline(run):
            run._r.get_or_add_rPr().get_or_add_vertAlign().set(qn("w:val"), "baseline")
        defaults.get_or_add_vertAlign().set(qn("w:val"), "superscript")
        base.font.subscript = True
        strong.font.superscript = True
        baseline(paragraphs[1].runs[2])
        paragraphs[2].runs[1].font.subscript = True
        baseline(paragraphs[2].runs[2])
        paragraphs[3].runs[1].font.subscript = True
        baseline(paragraphs[5].runs[0])
    archive = BytesIO()
    document.save(archive)
    assert archive.tell() <= 131072
    # Make this small generated fixture byte-reproducible between runs. The
    # python-docx package writer otherwise stamps members with wall-clock time.
    with ZipFile(archive) as source, open(file, "xb") as output, ZipFile(output, "w", compression=ZIP_DEFLATED) as target:
        assert len(source.infolist()) <= 32
        assert sum(info.file_size for info in source.infolist()) <= 2 * 1048576
        for part in source.infolist():
            entry = ZipInfo(part.filename, date_time=(2000, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            target.writestr(entry, source.read(part))
    with ZipFile(file) as saved:
        assert saved.testzip() is None
    reopened = docx.Document(file)
    expected = ALIGNED_EXPECTED if aligned else EXPECTED
    assert tuple(p.text for p in reopened.paragraphs) == tuple("".join(segment[0] for segment in p) for p in expected)
    assert reopened.part.part_related_by(RT.THEME).blob == theme.blob
    assert reopened.settings.element.find(qn("w:clrSchemeMapping")).get(qn("w:t1")) == "accent2"
    result = {"generator": "python-docx", "version": docx.__version__, "semanticCases": SEMANTIC_CASES,
              "anchorContentBytes": len(PAYLOAD.encode()), "referencedThemeAndSettings": True,
              "fixedZipTimestamps": True, "zipCrcAndWordReopenVerified": True}
    if aligned:
        paragraphs = reopened.paragraphs
        assert paragraphs[1].style.base_style.paragraph_format.alignment == WD_ALIGN_PARAGRAPH.RIGHT
        assert paragraphs[2]._p.pPr.find(qn("w:bidi")) is not None
        assert paragraphs[2]._p.pPr.find(qn("w:jc")).get(qn("w:val")) == "end"
        assert paragraphs[3]._p.pPr.find(qn("w:outlineLvl")).get(qn("w:val")) == "0"
        assert paragraphs[3].alignment == WD_ALIGN_PARAGRAPH.JUSTIFY
        assert paragraphs[4].alignment == WD_ALIGN_PARAGRAPH.RIGHT
        assert paragraphs[5].alignment == WD_ALIGN_PARAGRAPH.DISTRIBUTE
        result["expectedAlignedParagraphs"] = len(ALIGNMENT)
    if vertical:
        reopened_defaults = reopened.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
        assert reopened_defaults.find(qn("w:vertAlign")).get(qn("w:val")) == "superscript"
        assert paragraphs[1].style.base_style.font.subscript is True
        assert paragraphs[1].runs[1].style.base_style.font.superscript is True
        assert paragraphs[1].runs[2]._r.rPr.find(qn("w:vertAlign")).get(qn("w:val")) == "baseline"
        assert paragraphs[2].runs[1].font.subscript is True
        result["expectedVerticalSegments"] = sum(map(len, VERTICAL))
    if highlighting:
        paragraphs = reopened.paragraphs
        rpr = reopened.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
        assert rpr.find(qn("w:highlight")).get(qn("w:val")) == "yellow"
        assert paragraphs[1].style.base_style.element.rPr.highlight.get(qn("w:val")) == "darkCyan"
        assert paragraphs[1].runs[1].style.base_style.element.rPr.highlight.get(qn("w:val")) == "green"
        assert paragraphs[1].runs[3]._r.rPr.highlight.get(qn("w:val")) == "none"
        result["expectedHighlightSegments"] = sum(map(len, HIGHLIGHTS))
    if shading:
        paragraphs = reopened.paragraphs
        rpr = reopened.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
        assert rpr.find(qn("w:shd")).get(qn("w:fill")) == "FEDCBA"
        assert paragraphs[1].style.base_style.element.rPr.find(qn("w:shd")).get(qn("w:fill")) == "DDEEFF"
        assert paragraphs[1].runs[1].style.base_style.element.rPr.find(qn("w:shd")).get(qn("w:color")) == "BBAACC"
        assert paragraphs[2].runs[2]._r.rPr.find(qn("w:shd")).get(qn("w:val")) == "pct20"
        assert paragraphs[5].runs[0]._r.rPr.find(qn("w:shd")).get(qn("w:val")) == "nil"
        result["expectedShadingSegments"] = sum(map(len, SHADING))
    if paragraph_shading:
        ppr = reopened.styles.element.find(qn("w:docDefaults")).find(qn("w:pPrDefault")).find(qn("w:pPr"))
        assert ppr.find(qn("w:shd")).get(qn("w:themeFillTint")) == "99"
        assert paragraphs[1].style.base_style.element.pPr.find(qn("w:shd")).get(qn("w:fill")) == "E1EDFF"
        assert paragraphs[2]._p.pPr.find(qn("w:shd")).get(qn("w:val")) == "nil"
        assert paragraphs[3]._p.pPr.find(qn("w:shd")).get(qn("w:color")) == "CEE0FF"
        assert paragraphs[4]._p.pPr.find(qn("w:shd")).get(qn("w:val")) == "pct20"
        result["expectedParagraphShadingCases"] = len(PARAGRAPH_SHADING_LAYOUT)
    print(json.dumps(result))


def reference(aligned=False, vertical=False, highlighting=False, shading=False, paragraph_shading=False):
    def segment(text, color, strong, shift, highlight):
        value = escape(text)
        if shift:
            value = f"<{shift}>{value}</{shift}>"
        if strong:
            value = "<strong>" + value + "</strong>"
        background = f";background-color:{highlight}" if highlight else ""
        return f'<span style="color:{color}{background}">{value}</span>'

    expected = ALIGNED_EXPECTED if aligned else EXPECTED
    layout = PARAGRAPH_SHADING_LAYOUT if paragraph_shading else ALIGNMENT if aligned else [("p", None)] * len(expected)
    shifts = VERTICAL if vertical else [((None,) * len(row)) for row in expected]
    backgrounds = SHADING if shading else HIGHLIGHTS if highlighting else [((None,) * len(row)) for row in expected]
    def paragraph(runs, tag, style, expected_shifts, expected_backgrounds):
        style_attr = f' style="{style}"' if style else ""
        return f"<{tag}{style_attr}>" + "".join(segment(*item, shift, bg) for item, shift, bg in zip(runs, expected_shifts, expected_backgrounds, strict=True)) + f"</{tag}>"
    return ('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" '
            'content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'
            '</head><body>' + "".join(paragraph(runs, *style, shift, bg) for runs, style, shift, bg in zip(expected, layout, shifts, backgrounds, strict=True))
            + "</body></html>")


class Oracle(HTMLParser):
    def __init__(self, aligned=False, vertical=False, highlighting=False, paragraph_shading=False):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.paragraphs = []
        self.runs = None
        self.run = None
        self.csp = []
        self.root_count = self.body_count = 0
        self.styles = []
        self.layout = PARAGRAPH_SHADING_LAYOUT if paragraph_shading else ALIGNMENT if aligned else [("p", None)] * len(EXPECTED)
        self.vertical = vertical
        self.highlighting = highlighting

    def handle_starttag(self, tag, attrs):
        parent = self.stack[-1] if self.stack else None
        attributes = dict(attrs)
        assert len(attrs) == len(attributes)
        if tag == "meta":
            assert parent == "head"
            if set(attributes) == {"http-equiv", "content"}:
                assert attributes["http-equiv"].lower() == "content-security-policy"
                self.csp.append(attributes["content"])
            else:
                assert attributes in ({"charset": "utf-8"}, {"name": "viewport", "content": "width=device-width, initial-scale=1"})
            return
        if tag == "span":
            assert parent in ("p", "h1") and self.runs is not None and self.run is None
            assert set(attributes) == {"style"}
            match = re.fullmatch(r"color:(#[0-9a-f]{6}|CanvasText)(?:;background-color:(#[0-9a-f]{6}))?", attributes["style"])
            assert match
            assert self.highlighting or match[2] is None
            self.run = [match[1], False, hashlib.sha256(), 0, None, match[2]]
        elif tag in ("sup", "sub"):
            assert self.vertical and not attrs and parent in ("span", "strong")
            assert self.run is not None and self.run[3] == 0 and self.run[4] is None
            self.run[4] = tag
        else:
            if tag in ("p", "h1"):
                assert len(self.paragraphs) < len(self.layout)
                expected_tag, style = self.layout[len(self.paragraphs)]
                assert tag == expected_tag and attributes == ({"style": style} if style else {})
            else:
                assert not attrs
            assert (tag, parent) in {("html", None), ("head", "html"), ("body", "html"), ("title", "head"),
                                     ("style", "head"), ("p", "body"), ("h1", "body"), ("strong", "span")}
            if tag == "html":
                self.root_count += 1
            if tag == "body":
                self.body_count += 1
            if tag in ("p", "h1"):
                assert self.runs is None
                self.runs = []
            if tag == "strong":
                assert self.run is not None and not self.run[1] and self.run[3] == 0
                self.run[1] = True
        self.stack.append(tag)

    def handle_endtag(self, tag):
        assert self.stack and self.stack.pop() == tag
        if tag == "span":
            self.runs.append((self.run[0], self.run[1], self.run[2].hexdigest(), self.run[3], self.run[4], self.run[5]))
            self.run = None
        if tag in ("p", "h1"):
            assert len(self.paragraphs) < len(EXPECTED)
            self.paragraphs.append(tuple(self.runs))
            self.runs = None

    def handle_data(self, data):
        tag = self.stack[-1] if self.stack else None
        if tag in ("span", "strong", "sup", "sub"):
            # Require every character in an emphasized segment to have the same nesting.
            assert ("strong" in self.stack) == self.run[1]
            assert (tag if tag in ("sup", "sub") else None) == self.run[4]
            chunk = data.encode()
            self.run[2].update(chunk)
            self.run[3] += len(chunk)
        elif tag == "style":
            self.styles.append(data)
            assert sum(map(len, self.styles)) <= 512
        elif tag != "title":
            assert not data.strip()

    def handle_comment(self, data):
        raise AssertionError("Unexpected comment in generated HTML")

    def handle_pi(self, data):
        raise AssertionError("Unexpected processing instruction in generated HTML")

    def unknown_decl(self, data):
        raise AssertionError("Unexpected declaration in generated HTML")

    def handle_decl(self, decl):
        assert decl.lower() == "doctype html"


def validate(file, aligned=False, vertical=False, highlighting=False, shading=False, paragraph_shading=False):
    oracle = Oracle(aligned, vertical, highlighting or shading, paragraph_shading)
    decoder = codecs.getincrementaldecoder("utf-8")("strict")
    digest = hashlib.sha256()
    size = 0
    with open(file, "rb") as source:
        while chunk := source.read(65536):
            size += len(chunk)
            assert size <= 1048576
            digest.update(chunk)
            oracle.feed(decoder.decode(chunk))
    oracle.feed(decoder.decode(b"", final=True))
    oracle.close()
    assert not oracle.stack and oracle.run is None and oracle.runs is None
    assert oracle.root_count == oracle.body_count == 1
    assert oracle.csp == ["default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"]
    assert "".join(oracle.styles) in ("", "body{font-family:system-ui,sans-serif;line-height:1.5;max-width:80ch;margin:2rem auto;padding:0 1rem}"
                                          "p{white-space:pre-wrap}table{border-collapse:collapse}td{vertical-align:top;padding:.25rem .5rem}")
    expected = ALIGNED_EXPECTED if aligned else EXPECTED
    shifts = VERTICAL if vertical else [((None,) * len(row)) for row in expected]
    backgrounds = SHADING if shading else HIGHLIGHTS if highlighting else [((None,) * len(row)) for row in expected]
    gold = [tuple((color, strong, hashlib.sha256(text.encode()).hexdigest(), len(text.encode()), shift, bg)
                  for (text, color, strong), shift, bg in zip(p, row, colors, strict=True))
            for p, row, colors in zip(expected, shifts, backgrounds, strict=True)]
    assert oracle.paragraphs == gold, "Expected per-run text, color, structure or emphasis differs"
    result = {"bytes": size, "sha256": digest.hexdigest(), "semanticCases": SEMANTIC_CASES,
              "allRunTextColorAndEmphasisVerified": True, "independentHardcodedOracle": True}
    if aligned:
        result["alignmentCases"] = len(oracle.paragraphs)
        result["allParagraphAlignmentAndStructureVerified"] = True
    if vertical:
        result["verticalSegments"] = sum(map(len, VERTICAL))
        result["allRunVerticalAlignmentVerified"] = True
    if highlighting:
        result["highlightSegments"] = sum(map(len, HIGHLIGHTS))
        result["allRunHighlightingAndClearsVerified"] = True
    if shading:
        result["shadingSegments"] = sum(map(len, SHADING))
        result["allRunShadingAndHighlightPrecedenceVerified"] = True
    if paragraph_shading:
        result["paragraphShadingCases"] = len(oracle.paragraphs)
        result["paragraphAndRunShadingScopesVerified"] = True
    print(json.dumps(result))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Fixture validation must run with assertions enabled")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    args = sys.argv[1:]
    paragraph_shading = bool(args and args[-1] == "--paragraph-shading")
    if paragraph_shading:
        args.pop()
    shading = bool(args and args[-1] == "--run-shading")
    if shading:
        args.pop()
    highlighting = bool(args and args[-1] == "--run-highlight")
    if highlighting:
        args.pop()
    vertical = bool(args and args[-1] == "--run-vertical")
    if vertical:
        args.pop()
    aligned = bool(args and args[-1] == "--paragraph-alignment")
    if aligned:
        args.pop()
    assert not vertical or aligned
    assert not shading or not (highlighting or vertical) and aligned == paragraph_shading
    assert not paragraph_shading or shading
    mode = args[0]
    if mode == "generate":
        assert len(args) == 2
        generate(args[1], aligned, vertical, highlighting, shading, paragraph_shading)
    elif mode == "reference":
        assert len(args) == 1
        print(reference(aligned, vertical, highlighting, shading, paragraph_shading))
    elif mode == "validate":
        assert len(args) == 2
        validate(args[1], aligned, vertical, highlighting, shading, paragraph_shading)
    else:
        raise ValueError(mode)
