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
ROW_CSS = "tr>td[data-docx-row-fill]{background-color:var(--within-docx-row)}tr:last-child>td[data-docx-row-fill]{background-color:var(--within-docx-last-row)}"
STYLE_MARKER = b"<p>Style table checks</p>"
TABLE_END = b"</table>"
STYLE_ROWS = [
    [("010203", None), ("345678", "445566"), ("345678", "556677")],
    [("112233", "445566"), ("667788", "445566"), ("aabbcc", "556677")],
    [("112233", "445566"), (None, None), ("aabbcc", "556677")],
    [("112233", "445566"), ("99aabb", "445566"), ("aabbcc", "556677")],
]
CONDITION_ROWS = [
    [("010203", None), ("345678", None), ("224466", None)],
    [("112233", None), ("99aabb", None), ("aabbcc", None)],
    *STYLE_ROWS[2:],
]


def reference(shading, table_style, conditions=False):
    if not shading:
        return REFERENCE
    styles = iter(SHADING_STYLES)

    def cell(match):
        color = next(styles)
        return match[0][:-1] + (f' style="background-color:#{color}"' if color else "") + ">"

    result = re.sub(r"<td(?: [^>]*)?>", cell, REFERENCE)
    assert next(styles, "done") == "done"
    if table_style:
        def tag(color, last):
            if last:
                return f'<td data-docx-row-fill="1" style="--within-docx-row:#{color};--within-docx-last-row:#{last}">'
            return f'<td style="background-color:#{color}">' if color else "<td>"
        table = "<p>Style table checks</p><table>" + "".join(
            "<tr>" + "".join(tag(color, last) + f"<p>Style{row}{col}</p></td>"
                             for col, (color, last) in enumerate(values)) + "</tr>"
            for row, values in enumerate(CONDITION_ROWS if conditions else STYLE_ROWS)) + "</table>"
        trailing_text = "<p>" + TAIL + "</p>"
        assert result.count(trailing_text) == 1
        result = result.replace("</head>", "<style>" + ROW_CSS + "</style></head>").replace(trailing_text, table + trailing_text)
    return result


class Oracle(HTMLParser):
    def __init__(self, shading, table_style):
        super().__init__(convert_charrefs=True)
        self.events = []
        self.text = None
        self.csp = False
        self.shading = shading
        self.table_style = table_style
        self.collecting_style = False
        self.table_css = False

    def handle_starttag(self, tag, attrs):
        assert tag in {"html", "head", "meta", "title", "style", "body", "table", "tr", "td", "p"}, tag
        if tag in {"table", "tr", "td", "p"}:
            assert len(self.events) < 128
            if tag == "p":
                assert self.text is None and not attrs
                self.text = hashlib.sha256()
            else:
                geometry = attrs
                if self.shading and tag == "td" and attrs and attrs[-1][0] == "style":
                    if self.table_style and len(attrs) == 2 and attrs[0] == ("data-docx-row-fill", "1"):
                        assert re.fullmatch(r"--within-docx-row:#[0-9a-f]{6};--within-docx-last-row:#[0-9a-f]{6}", attrs[-1][1]), attrs
                        geometry = []
                    else:
                        assert re.fullmatch(r"background-color:#[0-9a-f]{6}", attrs[-1][1]), attrs
                        geometry = attrs[:-1]
                assert not geometry or (tag == "td" and geometry == [("colspan", "2"), ("rowspan", "00002")]), attrs
                self.events.append((tag, tuple(attrs)))
        if tag == "style":
            self.collecting_style = True
        if tag == "meta" and dict(attrs).get("http-equiv", "").lower() == "content-security-policy":
            self.csp = "default-src 'none'" in dict(attrs).get("content", "")

    def handle_endtag(self, tag):
        if tag == "p":
            assert self.text is not None
            self.events.append((tag, self.text.hexdigest()))
            self.text = None
        elif tag in {"table", "tr", "td"}:
            self.events.append(("/" + tag, ()))
        elif tag == "style":
            self.collecting_style = False

    def handle_data(self, text):
        if self.text is not None:
            self.text.update(text.encode("utf-8"))
        if self.collecting_style and ROW_CSS in text:
            self.table_css = True


def generate(file, shading, table_style, conditions=False):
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
        if table_style:
            from docx.enum.style import WD_STYLE_TYPE

            def element(parent, name, **attrs):
                node = OxmlElement("w:" + name)
                for key, value in attrs.items():
                    node.set(qn("w:" + key), value)
                parent.append(node)
                return node

            def region(owner, name, fill):
                shade(element(element(owner, "tblStylePr", type=name), "tcPr"), "clear", fill=fill)

            base = doc.styles.add_style("BaseSolidTest", WD_STYLE_TYPE.TABLE)
            child = doc.styles.add_style("ChildSolidTest", WD_STYLE_TYPE.TABLE)
            child.base_style = base
            props = element(base._element, "tblPr")
            element(props, "tblStyleRowBandSize", val="2")
            shade(props, "clear", fill="CCDDEE")
            for name, fill in [("firstCol", "112233"), ("lastCol", "AABBCC"), ("firstRow", "334455"),
                               ("band1Horz", "667788"), ("band2Horz", "99AABB"), ("nwCell", "010203")]:
                region(base._element, name, fill)
            for name, fill in [("firstRow", "345678"), ("lastRow", "445566"), ("seCell", "556677")]:
                region(child._element, name, fill)
            doc.add_paragraph("Style table checks")
            styled = doc.add_table(rows=4, cols=3)
            styled.style = child
            look = styled._tbl.tblPr.find(qn("w:tblLook"))
            for name, value in [("firstRow", "1"), ("lastRow", "1"), ("firstColumn", "1"),
                                ("lastColumn", "1"), ("noHBand", "0"), ("noVBand", "1"), ("val", "0600")]:
                look.set(qn("w:" + name), value)
            for row in range(4):
                for col in range(3):
                    styled.cell(row, col).text = f"Style{row}{col}"
            shade(styled.cell(2, 1)._tc.get_or_add_tcPr(), "nil", fill="FFFFFF")
            if conditions:
                region(child._element, "neCell", "224466")
                element(styled.rows[0]._tr.get_or_add_trPr(), "cnfStyle", val="100000000000")
                element(styled.cell(0, 0)._tc.get_or_add_tcPr(), "cnfStyle", val="001000000100")
                element(styled.cell(0, 1)._tc.get_or_add_tcPr(), "cnfStyle", val="000000000000")
                element(styled.cell(0, 2)._tc.get_or_add_tcPr(), "cnfStyle", lastColumn="1", firstRowLastColumn="1", val="001000000100")
                element(styled.rows[1]._tr.get_or_add_trPr(), "cnfStyle", oddHBand="0", evenHBand="1", val="000000100000")
                element(styled.cell(2, 1)._tc.get_or_add_tcPr(), "cnfStyle", firstRow="1")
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
        assert sorted(s.get(WORD + "val") for s in declarations) == ["clear"] * 5 + ["nil"] * (2 if table_style else 1) + ["pct20", "solid"]
        result["shadingDeclarations"] = len(declarations)
    if conditions:
        masks = list(xml.iter(WORD + "cnfStyle"))
        assert len(masks) == 6
        assert masks[3].get(WORD + "firstRowLastColumn") == "1" and masks[3].get(WORD + "val") == "001000000100"
        assert masks[4].get(WORD + "evenHBand") == "1" and masks[4].get(WORD + "oddHBand") == "0"
        result["conditionalMaskDeclarations"] = len(masks)
    print(json.dumps(result))


def validate(file, shading, table_style, conditions=False):
    expected, actual = Oracle(shading, table_style), Oracle(shading, table_style)
    expected.feed(reference(shading, table_style, conditions))
    expected.close()
    decoder = codecs.getincrementaldecoder("utf-8")("strict")
    count, offset = 0, -1
    fragment_start = fragment_end = -1
    overlap = b""
    digest = hashlib.sha256()
    with open(file, "rb") as stream:
        while block := stream.read(4096):
            if count == 0:
                offset = block.find(b'rowspan="00002"')
            if table_style and fragment_end < 0:
                window = overlap + block
                base = count - len(overlap)
                if fragment_start < 0 and (found := window.find(STYLE_MARKER)) >= 0:
                    fragment_start = base + found
                if fragment_start >= 0:
                    found = window.find(TABLE_END, max(0, fragment_start + len(STYLE_MARKER) - base))
                    if found >= 0:
                        fragment_end = base + found + len(TABLE_END)
                overlap = window[-(len(STYLE_MARKER) - 1):]
            count += len(block)
            assert count <= LIMIT
            digest.update(block)
            actual.feed(decoder.decode(block))
    actual.feed(decoder.decode(b"", final=True))
    actual.close()
    assert actual.csp and actual.text is None and actual.events == expected.events, actual.events
    assert not table_style or actual.table_css
    assert offset >= 0 and count > 3 * 65536
    cells = [dict(attrs) for tag, attrs in actual.events if tag == "td"]
    result = {"sha256": digest.hexdigest(), "columnSpans": [int(a["colspan"]) for a in cells if "colspan" in a],
              "rowSpans": [int(a["rowspan"]) for a in cells if "rowspan" in a], "outputBytes": count,
              "rowSpanDigitsByteOffset": offset + len('rowspan="'), "tableCells": len(cells),
              "nestedStructureVerified": True, "allTextAndPostPatchTailVerified": True, "csp": True}
    if shading:
        result.update(tableShadingCases=7, cellStyles=[a.get("style") for a in cells[:7]],
                      allShadingScopesAndPatchedMergeVerified=True)
    if table_style:
        assert fragment_start >= 4096 and 0 < fragment_end - fragment_start <= 4096
        assert fragment_end + 4096 < count, "Styled table preceded the large trailing text"
        result.update(styleCellCases=len(cells) - 7, styleCascadeAndFinalRowCssVerified=True,
                      styleFragmentStartByte=fragment_start, styleFragmentEndByte=fragment_end)
    if conditions:
        result["explicitConditionalFillCases"] = 5
    print(json.dumps(result))


if __name__ == "__main__":
    args = sys.argv[1:]
    masks_enabled = args[-1:] == ["--table-conditions"]
    if masks_enabled:
        args.pop()
    shading_enabled = args[-1:] == ["--table-shading"]
    if shading_enabled:
        args.pop()
    style_flag = args[-1:] == ["--table-style"]
    if style_flag:
        args.pop()
    styled_enabled = style_flag or masks_enabled
    shading_enabled = shading_enabled or styled_enabled
    if args == ["reference"]:
        sys.stdout.buffer.write(reference(shading_enabled, styled_enabled, masks_enabled).encode("utf-8"))
    else:
        assert len(args) == 2 and args[0] in {"generate", "validate"}
        {"generate": generate, "validate": validate}[args[0]](args[1], shading_enabled, styled_enabled, masks_enabled)
