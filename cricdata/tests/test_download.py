"""Downloads: a near-empty or broken file is asked for again, and never replaces a good one."""
import io
import zipfile

import pytest

from cricdata import download


def _zip() -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("1.json", "{}")
    return b.getvalue()


def _serve(monkeypatch, bodies):
    left = list(bodies)
    monkeypatch.setattr(download.urllib.request, "urlopen", lambda req, timeout: io.BytesIO(left.pop(0)))
    monkeypatch.setattr(download, "MIN_BYTES", {"all": 50})


def test_a_near_empty_archive_is_asked_for_again(tmp_path, monkeypatch):
    _serve(monkeypatch, [b"", b"<html>" + b"x" * 100, _zip()])
    waits = []
    f = download.fetch("all", tmp_path, sleep=waits.append)
    assert zipfile.is_zipfile(f) and waits == list(download.WAITS[:2]) and [p.name for p in tmp_path.iterdir()] == ["all_json.zip"]


def test_gives_up_and_keeps_the_file_we_had(tmp_path, monkeypatch):
    (tmp_path / "all_json.zip").write_bytes(_zip())
    _serve(monkeypatch, [b""] * (len(download.WAITS) + 1))
    with pytest.raises(RuntimeError, match="only 0 bytes"):
        download.fetch("all", tmp_path, sleep=lambda s: None)
    assert (tmp_path / "all_json.zip").read_bytes() == _zip() and len(list(tmp_path.iterdir())) == 1


def test_other_files_are_saved_as_they_come(tmp_path, monkeypatch):
    _serve(monkeypatch, [b"identifier,name\n"])
    assert download.fetch("people", tmp_path).read_text() == "identifier,name\n"


def test_a_web_page_in_place_of_the_file_is_quoted(tmp_path, monkeypatch):
    _serve(monkeypatch, [b"<html><style>p{}</style><h1>Back soon</h1></html>"] * (len(download.WAITS) + 1))
    monkeypatch.setattr(download, "MIN_BYTES", {"all": 500})
    with pytest.raises(RuntimeError, match="'Back soon'"):
        download.fetch("all", tmp_path, sleep=lambda s: None)
