"""Generate tiny deterministic XML inputs and independent exact NDJSON hashes."""

import hashlib
import json
from pathlib import Path
import sys
from xml.etree import ElementTree


root = Path(sys.argv[1]).resolve(strict=True)
assert root.is_dir() and (len(sys.argv) == 2 or sys.argv[2:] == ["--scale"])
chunk = 256 * 1024


def ndjson(events):
    return b"".join((json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8") for e in events)


def start(name, attributes=(), self_closing=False):
    return dict(type="startElement", name=name, attributes=[dict(name=k, value=v) for k, v in attributes], selfClosing=self_closing)


def end(name):
    return dict(type="endElement", name=name)


def text(value, cdata=False):
    return dict(type="text", value=value, **({"cdata": True} if cdata else {}))


short = '<row code="sample &amp; α"><name>Example 😀</name><!--note--><?example data?><![CDATA[a<b]]><empty/></row>'
short_events = [start("row", [("code", "sample & α")]), start("name"), text("Example 😀"), end("name"),
                dict(type="comment", value="note"), dict(type="processingInstruction", target="example", data="data"),
                text("a<b", True), start("empty", self_closing=True), end("row")]
cdata = 'é "🧪" 世界 ' * 1200
long_text = "keep & 😀\n" * 1800
long = '<row><![CDATA[' + cdata + ']]><n>' + long_text.replace("&", "&amp;") + '</n></row>'
long_events = [start("row"), text(cdata, True), start("n"), text(long_text), end("n"), end("row")]


def fixture(name, source_row, events, rows, expected_error=None):
    tail = "<!DOCTYPE catalog []>" if expected_error else ""
    source = ("<catalog>" + source_row * rows + tail + "</catalog>").encode("utf-8")
    path = root / f"{name}.xml"
    with path.open("xb") as out:
        out.write(source)
    result = dict(name=name, profileId="xml-to-ndjson", input=str(path), rows=rows, inputBytes=len(source),
                  inputSha256=hashlib.sha256(source).hexdigest())
    if expected_error:
        return result | dict(correctnessOnly=True, expectedError=expected_error)
    parsed = ElementTree.fromstring(source)
    assert parsed.tag == "catalog" and len(parsed) == rows and parsed[-1].tag == "row"
    expected = ndjson([dict(type="startDocument"), start("catalog")]) + ndjson(events) * rows + ndjson([end("catalog"), dict(type="endDocument")])
    return result | dict(outputBytes=len(expected), outputSha256=hashlib.sha256(expected).hexdigest(),
                         chunkSha256=[hashlib.sha256(expected[i:i + chunk]).hexdigest() for i in range(0, len(expected), chunk)])


def scale():
    source_row = long.encode("utf-8")
    assert ElementTree.fromstring(source_row).find("n").text == long_text
    rows = (128 * 1024 * 1024 + len(source_row) - 1) // len(source_row)
    digest = hashlib.sha256()
    input_bytes = 0
    path = root / "scaled-long-unicode.xml"
    with path.open("xb") as out:
        part = b"<catalog>"
        out.write(part); digest.update(part); input_bytes += len(part)
        for _ in range(rows):
            out.write(source_row); digest.update(source_row); input_bytes += len(source_row)
        part = b"</catalog>"
        out.write(part); digest.update(part); input_bytes += len(part)

    output_hash = hashlib.sha256()
    digests = []
    carry = bytearray()
    output_bytes = 0

    def fold(part):
        nonlocal output_bytes
        output_bytes += len(part)
        output_hash.update(part)
        carry.extend(part)
        if len(carry) >= chunk:
            digests.append(hashlib.sha256(carry[:chunk]).hexdigest())
            del carry[:chunk]

    fold(ndjson([dict(type="startDocument"), start("catalog")]))
    expected_row = ndjson(long_events)
    assert len(expected_row) < chunk
    for _ in range(rows):
        fold(expected_row)
    fold(ndjson([end("catalog"), dict(type="endDocument")]))
    if carry:
        digests.append(hashlib.sha256(carry).hexdigest())
    return dict(input=str(path), name="scaled-long-unicode", rows=rows, inputBytes=input_bytes,
                inputSha256=digest.hexdigest(), outputBytes=output_bytes, outputSha256=output_hash.hexdigest(), chunkSha256=digests)


if len(sys.argv) == 3:
    print(json.dumps([scale()]))
else:
    print(json.dumps([fixture("short-structured-events", short, short_events, 18000),
                      fixture("long-unicode-and-entities", long, long_events, 96),
                      fixture("late-dtd-after-output", short, short_events, 1800, "DTDs and custom or external entities")]))
