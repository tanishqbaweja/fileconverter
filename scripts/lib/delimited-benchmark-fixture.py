"""Generate small deterministic fixtures and an independent stdlib CSV oracle."""

import csv
from decimal import Decimal
import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(sys.argv[1])
CHUNK = 256 * 1024


class OutputFingerprint:
    def __init__(self):
        self.bytes = 0
        self.tail = bytearray()
        self.chunks = []
        self.sha = hashlib.sha256()

    def write(self, text):
        encoded = text.encode("utf-8")
        self.bytes += len(encoded)
        self.sha.update(encoded)
        self.tail.extend(encoded)
        while len(self.tail) >= CHUNK:
            self.chunks.append(hashlib.sha256(self.tail[:CHUNK]).hexdigest())
            del self.tail[:CHUNK]
        return len(text)

    def result(self):
        if self.tail:
            self.chunks.append(hashlib.sha256(self.tail).hexdigest())
        return {"outputBytes": self.bytes, "outputSha256": self.sha.hexdigest(), "chunkSha256": self.chunks}


def json_corpus(scale=False, array_controls=False):
    tests = []

    def save(name, route, source, oracle, rows, **options):
        fixture = ROOT / f"{name}.{'ndjson' if route == 'ndjson-to-json' else 'json'}"
        with fixture.open("x", encoding="utf-8", newline="") as handle:
            handle.write(source)
        return metadata(name, route, fixture, rows, oracle, **options)

    for route in () if array_controls else (("ndjson-to-json",) if scale else ("ndjson-to-json", "json-to-ndjson")):
        from_lines = route == "ndjson-to-json"
        fixture = ROOT / ("compact.ndjson" if from_lines else "compact.json")
        oracle = OutputFingerprint()
        rows = 820000 if scale else 65000
        with fixture.open("x", encoding="utf-8", newline="") as handle:
            if from_lines:
                oracle.write("[\r\n")
            else:
                handle.write("[\n")
            for index in range(rows):
                value = {"id": index, "name": "record 世界😀", "extra": {"items": ["quoted \" value", "line\nhere", 0.125, True, None]},
                         "text": "deterministic compact sample for matched lexical framing"}
                line = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
                if from_lines:
                    handle.write(line + "\n")
                    oracle.write((",\r\n" if index else "") + line)
                else:
                    handle.write((",\n" if index else "") + line)
                    oracle.write(line + "\n")
            if from_lines:
                oracle.write("\r\n]\r\n")
            else:
                handle.write("\n]\n")
        tests.append(metadata(route, route, fixture, rows, oracle))

    if scale:
        return tests

    literal = r'{"big":9007199254740993,"power":1e400,"dec":0.123456789123456789,"dup":1,"dup":2,"z":-0,"text":"line\n\u0061"}'
    pairs = json.loads(literal, parse_int=int, parse_float=Decimal, object_pairs_hook=list)
    assert pairs[:3] == [("big", 9007199254740993), ("power", Decimal("1e400")), ("dec", Decimal("0.123456789123456789"))]
    assert [value for key, value in pairs if key == "dup"] == [1, 2]
    long_value = '{"large":"' + "z" * 275000 + '","end":-0e-82}'
    oracle = OutputFingerprint()
    oracle.write("[\r\n" + literal + ",\r\n" + long_value + "\r\n]\r\n")
    if not array_controls:
        tests.append(save("exact-ndjson", "ndjson-to-json", "\t" + literal + " \r\n\t\r\n" + long_value, oracle, 2, correctnessOnly=True))
    pretty = '{\r\n "nested": [1e400, -0, 9007199254740993],\r\n "literal": ' + literal + '\r\n}'
    compact = '{ "nested": [1e400, -0, 9007199254740993], "literal": ' + literal + '}'
    assert json.loads(pretty, parse_float=Decimal) == json.loads(compact, parse_float=Decimal)
    oracle = OutputFingerprint()
    oracle.write(compact + "\n" + long_value + "\n")
    tests.append(save("exact-json-array", "json-to-ndjson", "[\n" + pretty + ",\n" + long_value + "]\n", oracle, 2, correctnessOnly=True))
    tests.append(save("invalid-json-array", "json-to-ndjson", "[" + long_value + ",]", None, 0,
                      correctnessOnly=True, expectedError="trailing comma"))
    if not array_controls:
        tests.append(save("invalid-ndjson", "ndjson-to-json", long_value + "\n\u00a0\n", None, 0,
                          correctnessOnly=True, expectedError="not valid JSON"))
    return tests


def metadata(name, route, fixture, rows, oracle, **options):
    with fixture.open("rb") as handle:
        input_hash = hashlib.file_digest(handle, "sha256").hexdigest()
    result = oracle.result() if oracle else {}
    return {"name": name, "profileId": route, "input": str(fixture), "rows": rows, "inputBytes": fixture.stat().st_size,
            "inputSha256": input_hash, **result, **options}


def json_table_corpus(scale=False, array_only=False):
    tests = []
    for source, output in (("json", "tsv"),) if scale or array_only else (("ndjson", "csv"), ("json", "tsv")):
        route = f"{source}-to-{output}"
        fixture = ROOT / f"ordinary-{route}.{source}"
        oracle = OutputFingerprint()
        rows = 1030000 if scale else 60000
        writer = csv.writer(oracle, delimiter="," if output == "csv" else "\t")
        writer.writerow(("id", "text", "nested", "amount", "flag", "absent"))
        with fixture.open("x", encoding="utf-8", newline="") as handle:
            if source == "json":
                handle.write("[\n")
            for index in range(rows):
                nested = {"list": ["text", 0.125, True, None], "room": "a b"}
                text = '世界😀,\t"newline\ntext'
                value = {"id": index, "text": text, "nested": nested, "amount": 0.125, "flag": False, "absent": None}
                raw = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
                nested_cell, amount = json.dumps(nested, separators=(",", ":")), "0.125"
                if scale and index % 8191 == 0:
                    amount = "0.123456789012345678900"
                    nested_cell = nested_cell.replace("0.125", "1e400")
                    raw = raw.replace('"amount":0.125', f'"amount":{amount}').replace('"text",0.125', '"text",1e400')
                    checked = json.loads(raw, parse_float=Decimal)
                    assert checked["amount"] == Decimal(amount) and checked["nested"]["list"][1] == Decimal("1e400")
                if source == "json" and index:
                    handle.write(",\n")
                handle.write(raw)
                if source == "ndjson":
                    handle.write("\n")
                writer.writerow((index, text, nested_cell, amount, "false", ""))
            if source == "json":
                handle.write("\n]\n")
        tests.append(metadata(f"ordinary-{route}", route, fixture, rows, oracle, columns=6))

    if scale:
        return tests

    numeric = ["9007199254740993", "1e400", "-0", "0.12345678912345678900"]
    header = ["2", "10", "big", "exp", "zero", "dec", "nested", "__proto__", "toString", "constructor", "text"]
    compact = r'{"n":[1e400,-0,9007199254740993],"d":1.00,"d":-0e-82,"s":"a b\u0061 \" \\"}'
    pretty = r'{ "n" : [ 1e400, -0, 9007199254740993 ], "d" : 1.00, "d":-0e-82, "s" : "a b\u0061 \" \\" }'
    number_text = dict(parse_int=str, parse_float=str, object_pairs_hook=list)
    assert json.loads(pretty, **number_text) == json.loads(compact, **number_text)
    first = ('{"10":10,"2":2,"big":%s,"exp":%s,"zero":%s,"dec":%s,' % tuple(numeric) +
             r'"nested":' + pretty + r',"__proto__":"literal","toString":null,"constructor":true,"text":"quoted\t\"世界\r\n"}')
    assert dict(json.loads(first, **number_text))["dec"] == numeric[-1]
    large = "z" * 275000
    second = '{"big":-0e-82,"text":"' + large + '","ignored":42}'
    duplicate = r'{"big":null,"\u0062ig":true}'
    for source in ("json",) if array_only else ("json", "ndjson"):
        for output in ("csv", "tsv"):
            route = f"{source}-to-{output}"
            for name, last in ((f"exact-{route}", None), (f"duplicate-{route}", duplicate)):
                fixture = ROOT / f"{name}.{source}"
                values = [first, second] + ([last] if last else [])
                text = "[\n" + ",\n".join(values) + "\n]" if source == "json" else "\t\r\n" + "\r\n".join(values)
                with fixture.open("x", encoding="utf-8", newline="") as handle:
                    handle.write(text)
                if last:
                    tests.append(metadata(name, route, fixture, 0, None, correctnessOnly=True, expectedError="duplicate top-level key"))
                    continue
                oracle = OutputFingerprint()
                writer = csv.writer(oracle, delimiter="," if output == "csv" else "\t")
                writer.writerow(header)
                writer.writerow([2, 10, *numeric, compact, "literal", "", "true", 'quoted\t"世界\r\n'])
                writer.writerow(["", "", "-0e-82", "", "", "", "", "", "", "", large])
                tests.append(metadata(name, route, fixture, 2, oracle, correctnessOnly=True))
    return tests


if sys.argv[2:] == ["--json-table-spans"]:
    print(json.dumps(json_table_corpus(array_only=True) + json_corpus(array_controls=True)))
    sys.exit(0)

if sys.argv[2:] in (["--json-table"], ["--scale-json-table"]):
    print(json.dumps(json_table_corpus(scale=sys.argv[2] == "--scale-json-table")))
    sys.exit(0)

if sys.argv[2:] in (["--json-reframing"], ["--scale-json-reframing"]):
    print(json.dumps(json_corpus(scale=sys.argv[2] == "--scale-json-reframing")))
    sys.exit(0)

corpus = []
cases = [("scale-wide", 125000, 64)] if sys.argv[2:] == ["--scale"] else [("common", 60000, 6), ("wide", 18000, 64)]
for name, rows, columns in cases:
    fixture = ROOT / f"{name}.csv"
    with fixture.open("x", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        for row in range(rows):
            values = [f"r{row:06d}c{col:02d} plain" for col in range(columns)]
            if row % 11 == 0:
                values[1] = 'comma, tab\there, "quote"'
                values[2] = "first\r\nsecond 世界😀"
            writer.writerow(values)
    oracle = OutputFingerprint()
    writer = csv.writer(oracle, delimiter="\t")
    with fixture.open(encoding="utf-8", newline="") as handle:
        count = 0
        for record in csv.reader(handle, strict=True):
            assert len(record) == columns
            writer.writerow(record)
            count += 1
    assert count == rows
    with fixture.open("rb") as handle:
        input_hash = hashlib.file_digest(handle, "sha256").hexdigest()
    corpus.append({"name": name, "input": str(fixture), "rows": rows, "columns": columns,
                   "inputBytes": fixture.stat().st_size, "inputSha256": input_hash, **oracle.result()})

print(json.dumps(corpus))
