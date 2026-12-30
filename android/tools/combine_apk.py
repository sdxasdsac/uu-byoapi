#!/usr/bin/env python3
"""Merge classes.dex into the resource APK produced by aapt2 link."""
import sys
import zipfile


def main():
    if len(sys.argv) != 4:
        print("usage: combine_apk.py <base.apk> <classes.dex> <out.apk>")
        return 2
    base_apk, dex_path, out_apk = sys.argv[1:4]
    with zipfile.ZipFile(base_apk) as zin, zipfile.ZipFile(out_apk, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
            zi.compress_type = item.compress_type
            zi.external_attr = item.external_attr
            zout.writestr(zi, data)
        zi = zipfile.ZipInfo("classes.dex", date_time=(2026, 12, 30, 10, 0, 0))
        zi.compress_type = zipfile.ZIP_DEFLATED
        with open(dex_path, "rb") as fh:
            zout.writestr(zi, fh.read())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
