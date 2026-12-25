"""Package the editable demo with portable UTF-8 filenames and no private files."""
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

base = Path(__file__).resolve().parents[1] / "dist"
story = base / "雾夜来信"
files = ["project.json", "素材来源.md"] + [
    "assets/" + name for name in ["sea.mp4", "0.png", "1.png", "2.png", "3.png"]
]
doc = json.loads((story / files[0]).read_text(encoding="utf-8"))
assert {a["relativePath"] for a in doc["assets"]} == set(files[2:])
archive = base / "雾夜来信.zip"
with ZipFile(archive, "w", ZIP_DEFLATED) as output:
    for item in files:
        source = story / item
        assert source.resolve().is_relative_to(story.resolve())
        output.write(source, "雾夜来信/" + item)
with ZipFile(archive) as checked:
    assert checked.testzip() is None
    assert checked.namelist() == ["雾夜来信/" + name for name in files]
    for info in checked.infolist():
        assert info.flag_bits & 0x800
        assert checked.read(info) == (base / info.filename).read_bytes()
        print(info.filename)
