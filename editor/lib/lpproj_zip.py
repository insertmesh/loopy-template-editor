"""Re-pack a Loopy Pro .lpproj (a renamed ZIP) — 02_prototype helper, v2.

Note: v1 used Python's zipfile writer and Loopy refused it, but later tests showed the
real cause was opening straight from Google Drive (file not downloaded yet). v2 writes the ZIP by hand in exactly the original's style:
- Unchanged entries are copied byte for byte (local header, compressed data,
  data descriptor). No recompression.
- Changed entries get new deflate data, but the same header fields as the
  original (version, flags incl. data descriptor, date/time, attributes).
- Central directory records are copied from the original; only CRC, sizes and
  offsets are updated. End record likewise.
=> With no changes, the output is byte-identical to the source.

Usage:
    py -3.15 -I lpproj_zip.py <source.lpproj> <output.lpproj>              (no changes)
    py -3.15 -I lpproj_zip.py <source.lpproj> <output.lpproj> --recompress-all
        (re-deflates every entry: tests that Loopy accepts our deflate data)

Safety: never writes the source. If the output exists, it is first copied to
<output folder>/_backups/<name>.<YYYY-MM-DD_HHMMSS>.lpproj.
"""
import shutil
import struct
import sys
import zlib
from datetime import datetime
from pathlib import Path

LOCAL_SIG, CENTRAL_SIG, END_SIG, DD_SIG = 0x04034B50, 0x02014B50, 0x06054B50, 0x08074B50


class Entry:
    pass


def read_entries(buf: bytes) -> tuple[list[Entry], bytes]:
    end = buf.rfind(struct.pack("<I", END_SIG))
    if end < 0:
        raise SystemExit("Not a ZIP: no end record.")
    end_rec = buf[end:]
    _, _, _, _, count, cd_size, cd_off, clen = struct.unpack("<IHHHHIIH", end_rec[:22])
    entries, pos = [], cd_off
    for _ in range(count):
        f = struct.unpack("<IHHHHHHIIIHHHHHII", buf[pos:pos + 46])
        if f[0] != CENTRAL_SIG:
            raise SystemExit("Bad central directory.")
        nl, el, cl = f[10], f[11], f[12]
        e = Entry()
        e.cd_record = bytearray(buf[pos:pos + 46 + nl + el + cl])
        e.name = buf[pos + 46:pos + 46 + nl].decode("utf-8")
        e.flag, e.method, e.crc, e.csize, e.usize, e.lho = f[3], f[4], f[7], f[8], f[9], f[16]
        lf = struct.unpack("<IHHHHHIIIHH", buf[e.lho:e.lho + 30])
        if lf[0] != LOCAL_SIG:
            raise SystemExit(f"Bad local header: {e.name}")
        hdr_len = 30 + lf[9] + lf[10]
        e.local_header = bytearray(buf[e.lho:e.lho + hdr_len])
        data_start = e.lho + hdr_len
        e.cdata = buf[data_start:data_start + e.csize]
        after = data_start + e.csize
        e.descriptor = b""
        if e.flag & 0x08:
            dlen = 16 if struct.unpack("<I", buf[after:after + 4])[0] == DD_SIG else 12
            e.descriptor = buf[after:after + dlen]
        entries.append(e)
        pos += 46 + nl + el + cl
    return entries, end_rec


def renamed(entry: "Entry", name: str) -> "Entry":
    """A copy of an entry under another name; header fields, flags, dates and data stay as they are."""
    raw = name.encode("ascii")            # ASCII only: these headers carry no UTF-8 name flag
    old = len(entry.name.encode("utf-8"))
    e = Entry()
    e.__dict__.update(entry.__dict__)
    e.name = name
    lh = entry.local_header
    e.local_header = bytearray(lh[:30]) + raw + lh[30 + old:]
    struct.pack_into("<H", e.local_header, 26, len(raw))
    cd = entry.cd_record
    e.cd_record = bytearray(cd[:46]) + raw + cd[46 + old:]
    struct.pack_into("<H", e.cd_record, 28, len(raw))
    return e


def deflate(data: bytes) -> bytes:
    c = zlib.compressobj(6, zlib.DEFLATED, -15)
    return c.compress(data) + c.flush()


def inflate(cdata: bytes) -> bytes:
    return zlib.decompress(cdata, -15)


def backup_if_exists(path: Path) -> Path | None:
    if not path.exists():
        return None
    folder = path.parent / "_backups"  # keeps the test folder showing just one file
    folder.mkdir(exist_ok=True)
    bak = folder / f"{path.stem}.{datetime.now():%Y-%m-%d_%H%M%S}{path.suffix}"
    shutil.copy2(path, bak)
    return bak


def repack(src: Path, dst: Path, replacements: dict[str, bytes] | None = None,
           recompress_all: bool = False, layout: list | None = None) -> None:
    """layout = [(output name, source name or None)] adds, renames or removes entries (controller
    profiles). A None source is a new entry and needs a replacement. Without layout: same entries as before."""
    replacements = dict(replacements or {})
    src, dst = Path(src).resolve(), Path(dst).resolve()
    if src == dst:
        raise SystemExit("Refusing: output must not be the source file.")
    buf = src.read_bytes()
    entries, end_rec = read_entries(buf)
    if layout is not None:
        by_name = {}          # a Loopy export can hold one name twice: keep both, in their order
        for e in entries:
            by_name.setdefault(e.name, []).append(e)
        used = {}
        def template_for(name):
            # a new entry borrows the header layout of a deflated entry of its own kind (15_plugin_browser:
            # Resources/*.moduleState next to controller profiles)
            kinds = [lambda e: e.name.endswith(".controllerprofile")] if name.endswith(".controllerprofile") else []
            if name.startswith("Resources/"):
                kinds.append(lambda e: e.name.startswith("Resources/") and e.method == 8)
            kinds.append(lambda e: e.method == 8)
            for k in kinds:
                e = next((x for x in entries if k(x)), None)
                if e is not None:
                    return e
            raise SystemExit(f"Refusing: no deflated entry to model {name} on")
        picked = []
        for name, source in layout:
            if source is None and name not in replacements:
                raise SystemExit(f"Refusing: new entry without data: {name}")
            if source is None:
                e = template_for(name)
            else:
                same_name = by_name[source]
                k = used.get((name, source), 0)
                used[(name, source)] = k + 1
                e = same_name[min(k, len(same_name) - 1)]
            if name == e.name:
                copy = Entry()
                copy.__dict__.update(e.__dict__)
                copy.cd_record = bytearray(e.cd_record)
                copy.local_header = bytearray(e.local_header)
                picked.append(copy)
            else:
                picked.append(renamed(e, name))
        moved = [name for name, source in layout if name != source]
        if any([n for n, _ in layout].count(m) > max(1, len(by_name.get(m, []))) for m in moved):
            raise SystemExit("Refusing: two entries with the same name")
        entries = picked
    names = {e.name for e in entries}
    if set(replacements) - names:
        raise SystemExit(f"Refusing: entries not in source: {set(replacements) - names}")
    if recompress_all:
        for e in entries:
            replacements.setdefault(e.name, inflate(e.cdata))

    out = bytearray()
    for e in entries:
        e.new_lho = len(out)
        if e.name not in replacements:
            out += e.local_header + e.cdata + e.descriptor
            continue
        if e.method != 8:
            raise SystemExit(f"Refusing: {e.name} is not deflate-compressed.")
        data = replacements[e.name]
        cdata = deflate(data)
        crc = zlib.crc32(data) & 0xFFFFFFFF
        e.crc, e.csize, e.usize = crc, len(cdata), len(data)
        lh = e.local_header
        if not (e.flag & 0x08):  # sizes live in the local header
            struct.pack_into("<III", lh, 14, crc, len(cdata), len(data))
        desc = b""
        if e.flag & 0x08:
            desc = (struct.pack("<I", DD_SIG) if len(e.descriptor) == 16 else b"") + \
                   struct.pack("<III", crc, len(cdata), len(data))
        out += lh + cdata + desc
    cd_off = len(out)
    for e in entries:
        rec = e.cd_record
        struct.pack_into("<III", rec, 16, e.crc, e.csize, e.usize)
        struct.pack_into("<I", rec, 42, e.new_lho)
        out += rec
    cd_size = len(out) - cd_off
    end = bytearray(end_rec)
    struct.pack_into("<HHII", end, 8, len(entries), len(entries), cd_size, cd_off)
    out += end

    bak = backup_if_exists(dst)
    if bak:
        print(f"Backup of old output: {bak.name}")
    tmp = dst.with_name(dst.name + ".tmp")
    tmp.write_bytes(out)
    tmp.replace(dst)
    verify(src, dst, set(replacements), layout)


def verify(src: Path, dst: Path, changed: set[str], layout: list | None = None) -> None:
    import zipfile
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst) as b:
        ia, ib = a.infolist(), b.infolist()
        want = [n for n, _ in layout] if layout is not None else [i.filename for i in ia]
        assert want == [i.filename for i in ib], "entry order differs"
        assert b.testzip() is None, "corrupt entry in output"
        if layout is None:
            for x, y in zip(ia, ib):
                if x.filename not in changed:
                    assert x.CRC == y.CRC, f"content differs: {x.filename}"
        else:
            crc = {}
            for i in ia:
                crc.setdefault(i.filename, set()).add(i.CRC)
            for (name, source), y in zip(layout, ib):
                if name not in changed:
                    assert y.CRC in crc[source], f"content differs: {name}"
    same = src.read_bytes() == dst.read_bytes()
    print(f"OK: {len(ib)} entries, same order, all CRCs valid; {len(changed)} entries rewritten.")
    print(f"Size: source {src.stat().st_size:,} bytes, output {dst.stat().st_size:,} bytes; "
          f"byte-identical to source: {same}")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 2:
        raise SystemExit(__doc__)
    repack(Path(args[0]), Path(args[1]), recompress_all="--recompress-all" in sys.argv)
