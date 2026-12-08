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


def json_corpus(scale=False):
    tests = []

    def save(name, route, source, oracle, rows, **options):
        fixture = ROOT / f"{name}.{'ndjson' if route == 'ndjson-to-json' else 'json'}"
        with fixture.open("x", encoding="utf-8", newline="") as handle:
            handle.write(source)
        return metadata(name, route, fixture, rows, oracle, **options)

    for route in (("ndjson-to-json",) if scale else ("ndjson-to-json", "json-to-ndjson")):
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
    tests.append(save("exact-ndjson", "ndjson-to-json", "\t" + literal + " \r\n\t\r\n" + long_value, oracle, 2, correctnessOnly=True))
    pretty = '{\r\n "nested": [1e400, -0, 9007199254740993],\r\n "literal": ' + literal + '\r\n}'
    compact = '{ "nested": [1e400, -0, 9007199254740993], "literal": ' + literal + '}'
    assert json.loads(pretty, parse_float=Decimal) == json.loads(compact, parse_float=Decimal)
    oracle = OutputFingerprint()
    oracle.write(compact + "\n" + long_value + "\n")
    tests.append(save("exact-json-array", "json-to-ndjson", "[\n" + pretty + ",\n" + long_value + "]\n", oracle, 2, correctnessOnly=True))
    tests.append(save("invalid-json-array", "json-to-ndjson", "[" + long_value + ",]", None, 0,
                      correctnessOnly=True, expectedError="trailing comma"))
    tests.append(save("invalid-ndjson", "ndjson-to-json", long_value + "\n\u00a0\n", None, 0,
                      correctnessOnly=True, expectedError="not valid JSON"))
    return tests


def metadata(name, route, fixture, rows, oracle, **options):
    with fixture.open("rb") as handle:
        input_hash = hashlib.file_digest(handle, "sha256").hexdigest()
    result = oracle.result() if oracle else {}
    return {"name": name, "profileId": route, "input": str(fixture), "rows": rows, "inputBytes": fixture.stat().st_size,
            "inputSha256": input_hash, **result, **options}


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
