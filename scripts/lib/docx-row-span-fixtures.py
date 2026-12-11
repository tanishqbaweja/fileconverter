"""Generate a small native DOCX and validate its browser-produced HTML independently."""
import codecs
import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from xml.etree import ElementTree
from zipfile import ZipFile


PAYLOAD = "α😀0123456789" * 9000
TAIL = "tail Ω " * 9000
LIMIT = 512 * 1024
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
REFERENCE = (
    '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" '
    'content="default-src \'none\'"></head><body><p>Before</p>'
    '<table><tr><td colspan="2" rowspan="00002"><p>' + PAYLOAD + '</p>'
    '<table><tr><td><p>Nested</p></td></tr></table><p></p></td><td><p>Cell two</p></td></tr>'
    '<tr><td><p>Continued row sibling</p></td></tr>'
    '<tr><td><p>A</p></td><td><p>B</p></td><td><p>C</p></td></tr></table>'
    '<p>' + TAIL + '</p><p>After patch</p></body></html>'
)
SHADING_STYLES = ("bada55", "102030", "ccddee", "4f81bd", None, None, "778899")


def reference(shading):
    if not shading:
        return REFERENCE
    styles = iter(SHADING_STYLES)

    def cell(match):
        color = next(styles)
        return match[0][:-1] + (f' style="background-color:#{color}"' if color else "") + ">"

    result = re.sub(r"<td(?: [^>]*)?>", cell, REFERENCE)
    assert next(styles, "done") == "done"
    return result


class Oracle(HTMLParser):
    def __init__(self, shading):
        super().__init__(convert_charrefs=True)
        self.events = []
        self.text = None
        self.csp = False
        self.shading = shading

    def handle_starttag(self, tag, attrs):
        assert tag in {"html", "head", "meta", "title", "style", "body", "table", "tr", "td", "p"}, tag
        if tag in {"table", "tr", "td", "p"}:
            assert len(self.events) < 64
            if tag == "p":
                assert self.text is None and not attrs
                self.text = hashlib.sha256()
            else:
                geometry = attrs
                if self.shading and tag == "td" and attrs and attrs[-1][0] == "style":
                    assert re.fullmatch(r"background-color:#[0-9a-f]{6}", attrs[-1][1]), attrs
                    geometry = attrs[:-1]
                assert not geometry or (tag == "td" and geometry == [("colspan", "2"), ("rowspan", "00002")]), attrs
                self.events.append((tag, tuple(attrs)))
        if tag == "meta" and dict(attrs).get("http-equiv", "").lower() == "content-security-policy":
            self.csp = "default-src 'none'" in dict(attrs).get("content", "")

    def handle_endtag(self, tag):
        if tag == "p":
            assert self.text is not None
            self.events.append((tag, self.text.hexdigest()))
            self.text = None
        elif tag in {"table", "tr", "td"}:
            self.events.append(("/" + tag, ()))

    def handle_data(self, text):
        if self.text is not None:
            self.text.update(text.encode("utf-8"))


def generate(file, shading):
    import docx

    doc = docx.Document()
    doc.add_paragraph("Before")
    table = doc.add_table(rows=3, cols=3)
    cell = table.cell(0, 0).merge(table.cell(1, 1))
    cell.text = PAYLOAD
    nested = cell.add_table(rows=1, cols=1)
    nested.cell(0, 0).text = "Nested"
    table.cell(0, 2).text = "Cell two"
    table.cell(1, 2).text = "Continued row sibling"
    for index, letter in enumerate("ABC"):
        table.cell(2, index).text = letter
    if shading:
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn

        def shade(owner, val, **values):
            element = OxmlElement("w:shd")
            element.set(qn("w:val"), val)
            for key, text in values.items():
                element.set(qn("w:" + key), text)
            owner.append(element)

        shade(table._tbl.tblPr, "clear", fill="CCDDEE")
        shade(cell._tc.get_or_add_tcPr(), "clear", fill="BADA55")
        shade(nested._tbl.tblPr, "clear", fill="102030")
        continued = table.rows[1]._tr
        exception = OxmlElement("w:tblPrEx")
        shade(exception, "clear", themeFill="accent1", fill="010203")
        continued.insert(0, exception)
        shade(continued.tc_lst[0].get_or_add_tcPr(), "clear", fill="FF0000")
        shade(table.cell(2, 0)._tc.get_or_add_tcPr(), "nil", fill="FFFFFF")
        shade(table.cell(2, 1)._tc.get_or_add_tcPr(), "pct20", fill="112233")
        shade(table.cell(2, 2)._tc.get_or_add_tcPr(), "solid", fill="ABCDEF", color="778899")
    doc.add_paragraph(TAIL)
    doc.add_paragraph("After patch")
    with open(file, "xb") as stream:
        doc.save(stream)
    with ZipFile(file) as z, z.open("word/document.xml") as stream:
        data = stream.read(LIMIT + 1)
    assert len(data) <= LIMIT
    xml = ElementTree.fromstring(data)
    pairs = [(p.find(WORD + "gridSpan").get(WORD + "val"), p.find(WORD + "vMerge").get(WORD + "val", "continue"))
             for p in xml.iter(WORD + "tcPr") if p.find(WORD + "vMerge") is not None]
    assert pairs == [("2", "restart"), ("2", "continue")], pairs
    result = {"generator": "python-docx", "version": docx.__version__, "wordGridSpans": [2, 2],
              "verticalMergeRoles": [p[1] for p in pairs], "anchorContentBytes": len(PAYLOAD.encode("utf-8"))}
    if shading:
        declarations = list(xml.iter(WORD + "shd"))
        assert sorted(s.get(WORD + "val") for s in declarations) == ["clear"] * 5 + ["nil", "pct20", "solid"]
        result["shadingDeclarations"] = len(declarations)
    print(json.dumps(result))


def validate(file, shading):
    expected, actual = Oracle(shading), Oracle(shading)
    expected.feed(reference(shading))
    expected.close()
    decoder = codecs.getincrementaldecoder("utf-8")("strict")
    count, offset = 0, -1
    digest = hashlib.sha256()
    with open(file, "rb") as stream:
        while block := stream.read(4096):
            if count == 0:
                offset = block.find(b'rowspan="00002"')
            count += len(block)
            assert count <= LIMIT
            digest.update(block)
            actual.feed(decoder.decode(block))
    actual.feed(decoder.decode(b"", final=True))
    actual.close()
    assert actual.csp and actual.text is None and actual.events == expected.events, actual.events
    assert offset >= 0 and count > 3 * 65536
    cells = [dict(attrs) for tag, attrs in actual.events if tag == "td"]
    result = {"sha256": digest.hexdigest(), "columnSpans": [int(a["colspan"]) for a in cells if "colspan" in a],
              "rowSpans": [int(a["rowspan"]) for a in cells if "rowspan" in a], "outputBytes": count,
              "rowSpanDigitsByteOffset": offset + len('rowspan="'), "tableCells": len(cells),
              "nestedStructureVerified": True, "allTextAndPostPatchTailVerified": True, "csp": True}
    if shading:
        result.update(tableShadingCases=len(cells), cellStyles=[a.get("style") for a in cells],
                      allShadingScopesAndPatchedMergeVerified=True)
    print(json.dumps(result))


if __name__ == "__main__":
    args = sys.argv[1:]
    shading_enabled = args[-1:] == ["--table-shading"]
    if shading_enabled:
        args.pop()
    if args == ["reference"]:
        sys.stdout.buffer.write(reference(shading_enabled).encode("utf-8"))
    else:
        assert len(args) == 2 and args[0] in {"generate", "validate"}
        {"generate": generate, "validate": validate}[args[0]](args[1], shading_enabled)
