"""Fail closed on unknown iOS icon encodings. No network, signing keys or user data."""
import ctypes
import hashlib
import json
import plistlib
import re
import struct
import sys
import zlib
from pathlib import Path

NAME = "SleepyFoxPrimary"
BUNDLE = "no.strandeconsulting.sleepy"
BLUE = "a0b7fd1e1cf054981f30acbeb1b2e1e2c5cab8cbfe5ab505642bb45d70dce555"
FOX = "a8b1c04e85ed52ef2f05714215ebd76da7191c612d1cce0f241256d337ca3fb2"
RETIRED = {
    "29e4777e319de3ee5a52c3a8004ec19d0568414004257e36d7c94a077d71c93b",
    "1b5002b74a5500e697298ced06ca2811ac33f2771f236f3c720ff23243890530",
}
WEB = {
    "favicon.svg": "9f9dfccd44ca873e429a9508d1ca0fe19d58a8417c26033d1475288c6942957e",
    "icons/apple-touch-icon.png": "68289d7d1e85c867947667154992685366cac2a44d2fd87f541b26953794f84b",
    "icons/badge-96.png": "22d0c3a6983d880a68b9a436e42f64de16c79e64743bdfdf5e49d35fbfd14254",
    "icons/icon-192.png": "319d5d45f9a95e83a4656dbe3e8b25a03aab0fec847b65a0221c3782d75d4a9d",
    "icons/icon-512-maskable.png": "9de4a4e4a3a1030bceccf7210a976aeb7765e52170cb2b74512b268b211dd59a",
    "icons/icon-512.png": "ccfa0c7f8e37084b5cc7da6d317bdf3a33e9fe10cbe3b2cc095ac40cc001990a",
}


def require(value, message):
    if not value:
        raise SystemExit(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_web(root):
    for file, expected in WEB.items():
        data = (root / file).read_bytes()
        # Git on Windows may materialize text resources with CRLF endings.
        if file.endswith(".svg"):
            data = data.replace(b"\r\n", b"\n")
        require(digest(data) == expected, "Unexpected web identity: " + file)
    require({p.name for p in (root / "icons").iterdir()} == {Path(k).name for k in WEB if "/" in k},
            "Unexpected web icon variants")
    require("/icons/apple-touch-icon.png" in (root / "index.html").read_text(), "Apple touch icon missing")


def sources():
    root = Path("ios/App")
    catalogs = list(root.rglob("*.appiconset"))
    require(catalogs == [root / "App/Assets.xcassets" / (NAME + ".appiconset")], "Unexpected app icon set")
    source = catalogs[0] / (NAME + ".png")
    require(digest(source.read_bytes()) == "94775a527dccad099d1279a4c19fd6b4175d1ad58f558390b1e2858f84fb45fb",
            "Official source changed after sync")
    images = json.loads((catalogs[0] / "Contents.json").read_text())["images"]
    require(images == [dict(filename=source.name, size="1024x1024", platform="ios", idiom="universal")],
            "Unexpected universal icon or appearance override")
    project = (root / "App.xcodeproj/project.pbxproj").read_text()
    require(re.findall(r"ASSETCATALOG_COMPILER_APPICON_NAME = ([^;]+);", project) == [NAME, NAME],
            "Both build configurations must select the official icon")
    for file in root.rglob("*.png"):
        require(digest(file.read_bytes()) not in RETIRED, "Capacitor template in native resources")
    verify_web(Path("dist-ios"))


def lzfse(block, length):
    if sys.platform != "darwin":
        # Offline archival comparisons on Windows. Production CI uses Apple's framework.
        import lzfse as decoder
        return decoder.decompress(block)
    lib = ctypes.CDLL("/usr/lib/libcompression.dylib")
    decode = lib.compression_decode_buffer
    decode.restype = ctypes.c_size_t
    decode.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_char_p,
                       ctypes.c_size_t, ctypes.c_void_p, ctypes.c_int]
    output = ctypes.create_string_buffer(length + 1)
    require(decode(output, length + 1, block, len(block), None, 0x801) == length, "LZFSE size mismatch")
    return output.raw[:length]


def catalog_pixels(car):
    # Xcode's current universal asset layout. Never silently pass an unparsed catalog.
    offsets = [m.start() for m in re.finditer(b"ISTC", car)] + [len(car)]
    icons = []
    for start, end in zip(offsets, offsets[1:]):
        w, h = struct.unpack_from("<II", car, start + 12)
        name = car[start + 40:start + 168].split(b"\0")[0]
        require(not name.startswith(b"splash-2732"), "Obsolete Capacitor splash rendition")
        if (w, h) != (1024, 1024):
            require((w,h) in {(0,0),(128,91),(256,182),(384,273)}, "Review new catalog rendition")
            continue
        raw = bytearray()
        chunk = car[start:end]
        for marker in re.finditer(b"KCBC", chunk):
            pos = marker.start()
            rows, length = struct.unpack_from("<II", chunk, pos + 12)
            require(0 < rows <= h and length <= len(chunk), "Unexpected compression block")
            raw.extend(lzfse(chunk[pos+20:pos+20+length], rows*w*4))
        require(len(raw) == w*h*4 and min(raw[3::4]) == 255, "Unexpected icon layout or alpha")
        rgb = bytearray(w*h*3)
        for c in range(3):
            rgb[c::3] = raw[2-c::4]
        require(digest(rgb) != BLUE, "Build 54 Capacitor icon detected")
        require(digest(rgb) == FOX, "Compiled full-size icon differs from the approved artwork")
        icons.append(rgb)
    require(len(icons) == 1, "Expected one universal icon in Assets.car")
    return icons[0]


def standalone(file, master, rgb_out=None):
    # iOS optimized (CgBI) or standard PNG. Reconstruct PNG filters before comparison.
    b = file.read_bytes()
    apple = b[12:16] == b"CgBI"
    packed = bytearray()
    off = 8
    while off < len(b):
        length, kind = struct.unpack_from(">I4s", b, off)
        if kind == b"IHDR":
            w,h,depth,mode,_,_,interlace = struct.unpack_from(">IIBBBBB", b, off+8)
        if kind == b"IDAT":
            packed.extend(b[off+8:off+8+length])
        off += length + 12
    require(w == h and 20 <= w <= 1024 and depth == 8 and mode in (2,6) and not interlace, "Unknown icon format")
    channels = 4 if mode == 6 else 3
    raw = zlib.decompress(packed, -15 if apple else 15)
    previous = bytearray(w*channels)
    total = 0
    for y in range(h):
        offset = y*(len(previous)+1)
        kind = raw[offset]
        row = bytearray(raw[offset+1:offset+1+len(previous)])
        for i in range(len(row)):
            a = row[i-channels] if i >= channels else 0
            c = previous[i-channels] if i >= channels else 0
            up = previous[i]
            p = a+up-c
            paeth = min((a,up,c), key=lambda x: abs(p-x))
            row[i] = (row[i]+(0,a,up,(a+up)//2,paeth)[kind]) & 255
        for x in range(w):
            anchor = 3*(int((y+.5)*1024/h)*1024 + int((x+.5)*1024/w))
            if rgb_out is not None:
                rgb_out.extend(row[x*channels+(2-c if apple else c)] for c in range(3))
            total += sum(abs(row[x*channels+(2-c if apple else c)]-master[anchor+c]) for c in range(3))
        previous = row
    require(total/(3*w*h) < 12, "Non-fox icon: " + file.name)
    return w


def signed(root):
    info = plistlib.loads((root / "Info.plist").read_bytes())
    require(info["CFBundleIdentifier"] == BUNDLE, "Unexpected app")
    pixels = catalog_pixels((root / "Assets.car").read_bytes())
    require(info["CFBundleIcons"]["CFBundlePrimaryIcon"]["CFBundleIconName"] == NAME, "Stale icon name")
    require("CFBundleIconFiles" not in info and "CFBundleIconFile" not in info, "Legacy icon override")
    for key in ("CFBundleIcons","CFBundleIcons~ipad"):
        group = info[key]
        require(not group.get("CFBundleAlternateIcons"), "Unexpected alternate icons")
        primary = group["CFBundlePrimaryIcon"]
        require(primary.get("CFBundleIconName",NAME) == NAME, "Unexpected iPad icon")
        for prefix in primary["CFBundleIconFiles"]:
            require(prefix.startswith(NAME) and any(root.glob(prefix+"*.png")), "Missing named icon")
    sizes = set()
    for file in root.glob("*.png"):
        require(file.name.startswith(NAME), "Unexpected loose icon")
        sizes.add(standalone(file,pixels))
    require({120,152} <= sizes, "Missing standalone iPhone/iPad renditions")
    require([p.name for p in (root/"PlugIns").glob("*.appex")] == ["SleepyWidgets.appex"],
            "Review unexpected notification provider")
    widget = root/"PlugIns/SleepyWidgets.appex/Assets.car"
    require(b"SleepyFoxMark" in widget.read_bytes(), "Missing widget fox")
    verify_web(root/"public")
    print("Signed notification identity verified", info["CFBundleVersion"], NAME, sorted(sizes))


if __name__ == "__main__":
    if len(sys.argv) == 2:
        signed(Path(sys.argv[1]))
    else:
        sources()
