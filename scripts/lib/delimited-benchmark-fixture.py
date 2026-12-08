"""Generate small deterministic fixtures and an independent stdlib CSV oracle."""

import csv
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
