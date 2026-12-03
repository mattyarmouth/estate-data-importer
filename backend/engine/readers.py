"""
Streaming readers for CSV/TSV/TXT and XLSX. They never load the whole file into memory and they
explain damage in plain English instead of crashing.
"""
from __future__ import annotations

import codecs
import csv
import datetime as dt
import hashlib
import io
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

csv.field_size_limit(50_000_000)

DELIMITERS = [",", ";", "\t", "|"]


class FileProblem(Exception):
    """A problem with the whole file. `message` is plain English and safe to show to users."""

    def __init__(self, message: str, line: int | None = None):
        super().__init__(message)
        self.message = message
        self.line = line


@dataclass
class FileFormat:
    kind: str                    # csv | xlsx
    encoding: str = "utf-8"
    delimiter: str = ","
    sheet: str | None = None
    header_line: int = 1
    warnings: list[str] = field(default_factory=list)

    def to_dict(self):
        return {"kind": self.kind, "encoding": self.encoding, "delimiter": self.delimiter, "sheet": self.sheet,
                "header_line": self.header_line, "warnings": self.warnings}

    @classmethod
    def from_dict(cls, d):
        return cls(**d)


@dataclass
class Row:
    index: int          # 1-based data row number (first row after the header = 1)
    line: int           # line in the file where the row starts (spreadsheet row for XLSX)
    values: dict        # header -> value
    extra: list         # values beyond the header width


def sha256_file(path: str | Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _detect_encoding(path: Path) -> str:
    """UTF-8 (with or without BOM) if the whole file decodes cleanly, otherwise Windows-1252."""
    dec = codecs.getincrementaldecoder("utf-8")()
    with open(path, "rb") as f:
        head = f.read(3)
        f.seek(0)
        try:
            for block in iter(lambda: f.read(1 << 20), b""):
                dec.decode(block)
            dec.decode(b"", final=True)
        except UnicodeDecodeError:
            return "cp1252"
    return "utf-8-sig" if head == codecs.BOM_UTF8 else "utf-8"


def _detect_delimiter(sample: str) -> str:
    lines = sample.splitlines()[:50]
    if not lines:
        return ","
    best, best_score = ",", (-1, -1.0, -1)
    for d in DELIMITERS:
        try:
            counts = [len(r) for r in csv.reader(io.StringIO("\n".join(lines)), delimiter=d)]
        except csv.Error:
            continue
        if not counts:
            continue
        mode = max(set(counts), key=counts.count)
        consistency = counts.count(mode) / len(counts)
        score = (1 if mode > 1 else 0, round(consistency, 2), mode)
        if score > best_score:
            best, best_score = d, score
    return best


def detect_format(path: str | Path) -> FileFormat:
    path = Path(path)
    if path.stat().st_size == 0:
        raise FileProblem("This file is empty.")
    with open(path, "rb") as f:
        magic = f.read(4)
    suffix = path.suffix.lower()
    if magic == b"PK\x03\x04" or suffix in {".xlsx", ".xlsm"}:
        if suffix not in {".xlsx", ".xlsm"} and magic != b"PK\x03\x04":
            raise FileProblem("This file type isn't supported. Please upload a CSV or Excel (.xlsx) file.")
        return _detect_xlsx(path)
    if suffix in {".xls", ".mdb", ".accdb", ".zip", ".pdf", ".docx"}:
        raise FileProblem("This file type isn't supported yet. Please ask the customer for a CSV or .xlsx export.")
    if b"\x00" in magic:
        raise FileProblem("This doesn't look like a text or spreadsheet file. "
                          "Please ask the customer to re-export it as CSV.")
    enc = _detect_encoding(path)
    with open(path, encoding=enc, newline="") as f:
        sample = f.read(65536)
    fmt = FileFormat(kind="csv", encoding=enc, delimiter=_detect_delimiter(sample))
    if enc == "cp1252":
        fmt.warnings.append("The file wasn't saved as UTF-8, so we read it as a Windows file. "
                            "Check that special characters like £ and accents look right in the preview.")
    return fmt


def _detect_xlsx(path: Path) -> FileFormat:
    import openpyxl
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception:  # noqa: BLE001 - openpyxl raises many different errors for damaged or locked files
        raise FileProblem("This Excel file is damaged or password-protected. "
                          "Please ask the customer to re-export it.") from None
    try:
        visible = [ws for ws in wb.worksheets if ws.sheet_state == "visible"]
        hidden = [ws.title for ws in wb.worksheets if ws.sheet_state != "visible"]
        chosen = None
        for ws in visible:
            for row in ws.iter_rows(min_row=1, max_row=5, values_only=True):
                if sum(1 for v in row if v not in (None, "")) >= 2:
                    chosen = ws
                    break
            if chosen:
                break
        if not chosen:
            raise FileProblem("We couldn't find any data in this Excel file.")
        fmt = FileFormat(kind="xlsx", encoding="utf-8", delimiter="", sheet=chosen.title)
        others = [ws.title for ws in visible if ws is not chosen]
        if others:
            fmt.warnings.append(f"This workbook has other sheets that we did not read: {', '.join(others)}.")
        if hidden:
            fmt.warnings.append(f"This workbook has hidden sheets that we did not read: {', '.join(hidden)}.")
        return fmt
    finally:
        wb.close()


def _cell_to_str(v) -> str:
    if v is None:
        return ""
    if isinstance(v, dt.datetime):
        return v.date().isoformat() if v.time() == dt.time(0) else v.isoformat(sep=" ")
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, float):
        if v.is_integer() and abs(v) < 1e15:
            return str(int(v))
        return repr(v)
    return str(v)


def _norm_header(h: str) -> str:
    return " ".join(str(h).split()).casefold()


def iter_rows(path: str | Path, fmt: FileFormat, *, max_field_chars: int = 1_000_000,
              max_record_lines: int = 200, stats: dict | None = None) -> tuple[list[str], Iterator[Row]]:
    """Returns (headers, row iterator). Skips blank rows and repeated header rows (counted in `stats`)."""
    stats = stats if stats is not None else {}
    stats.setdefault("blank_rows", 0)
    stats.setdefault("repeated_headers", 0)
    if fmt.kind == "xlsx":
        return _iter_xlsx(Path(path), fmt, stats)
    return _iter_csv(Path(path), fmt, max_field_chars, max_record_lines, stats)


def _make_headers(raw_headers: list[str]) -> list[str]:
    headers: list[str] = []
    seen: dict[str, int] = {}
    for i, h in enumerate(raw_headers):
        h = " ".join(str(h or "").split()) or f"Column {i + 1}"
        if h in seen:
            seen[h] += 1
            h = f"{h} ({seen[h]})"
        else:
            seen[h] = 1
        headers.append(h)
    return headers


def _iter_csv(path: Path, fmt: FileFormat, max_field_chars: int, max_record_lines: int, stats: dict):
    # Not a `with` block: the file must stay open while the caller works through the rows; gen() closes it.
    f = open(path, encoding=fmt.encoding, newline="", errors="strict")  # noqa: SIM115
    reader = csv.reader(f, delimiter=fmt.delimiter, strict=False)
    prev_line = 0
    raw_headers = None
    header_line = 1
    try:
        for rec in reader:
            start = prev_line + 1
            prev_line = reader.line_num
            if any(c.strip() for c in rec):
                raw_headers = rec
                header_line = start
                break
    except csv.Error as e:
        f.close()
        raise FileProblem(f"We couldn't read the first line of this file ({e}).", 1) from None
    except UnicodeDecodeError:
        f.close()
        raise FileProblem("This file uses an unexpected character encoding. "
                          "Please ask the customer to export it as UTF-8 CSV.", 1) from None
    if raw_headers is None:
        f.close()
        raise FileProblem("This file has no data in it.")
    headers = _make_headers(raw_headers)
    fmt.header_line = header_line
    norm_headers = [_norm_header(h) for h in raw_headers]

    def gen():
        nonlocal prev_line
        index = 0
        try:
            for rec in reader:
                start = prev_line + 1
                prev_line = reader.line_num
                if prev_line - start + 1 > max_record_lines:
                    raise FileProblem(
                        f"This file is damaged from line {start:,}: a quote mark (\") is never closed, so the rest "
                        "of the file runs together. Please ask the customer to re-export the file.", start)
                if any(len(c) > max_field_chars for c in rec):
                    raise FileProblem(f"Line {start:,} has a value that is far too large to be real data. "
                                      "The file may be damaged. Please ask the customer to re-export it.", start)
                if not any(c.strip() for c in rec):
                    stats["blank_rows"] += 1
                    continue
                if [_norm_header(c) for c in rec[:len(norm_headers)]] == norm_headers:
                    stats["repeated_headers"] += 1
                    continue
                index += 1
                n = len(headers)
                values = {h: (rec[i] if i < len(rec) else "") for i, h in enumerate(headers)}
                extra = [c for c in rec[n:] if c.strip()]
                yield Row(index, start, values, extra)
        except UnicodeDecodeError:
            raise FileProblem("Part of this file uses an unexpected character encoding. "
                              "Please ask the customer to export it as UTF-8 CSV.", prev_line) from None
        finally:
            f.close()

    return headers, gen()


def _iter_xlsx(path: Path, fmt: FileFormat, stats: dict):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[fmt.sheet]
    rows = ws.iter_rows(values_only=True)
    raw_headers, line = None, 0
    for r in rows:
        line += 1
        if sum(1 for v in r if v not in (None, "")) >= 2:
            raw_headers = [_cell_to_str(v) for v in r]
            break
    if raw_headers is None:
        wb.close()
        raise FileProblem("We couldn't find any data in this Excel file.")
    while raw_headers and not raw_headers[-1]:
        raw_headers.pop()
    headers = _make_headers(raw_headers)
    fmt.header_line = line
    norm_headers = [_norm_header(h) for h in raw_headers]

    def gen():
        nonlocal line
        index = 0
        try:
            for r in rows:
                line += 1
                vals = [_cell_to_str(v) for v in r]
                if not any(v.strip() for v in vals):
                    stats["blank_rows"] += 1
                    continue
                if [_norm_header(c) for c in vals[:len(norm_headers)]] == norm_headers:
                    stats["repeated_headers"] += 1
                    continue
                index += 1
                n = len(headers)
                values = {h: (vals[i] if i < len(vals) else "") for i, h in enumerate(headers)}
                extra = [c for c in vals[n:] if c.strip()]
                yield Row(index, line, values, extra)
        finally:
            wb.close()

    return headers, gen()
