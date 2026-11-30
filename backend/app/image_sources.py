"""Resolve author-controlled image references to controlled display endpoints."""

import hashlib
import hmac
import re
from urllib.parse import urlencode, urlsplit

from .db import db

_RASTER = re.compile(r"/media/(?:[\w.-]+/)*[\w.-]+\.(?:png|jpe?g|webp|gif|avif)", re.I | re.ASCII)
_APPROVED = re.compile(r"/media/_svg/[1-9][0-9]*")


def raster_signature(url: str) -> str:
    with db() as conn:
        key = conn.execute("SELECT value FROM schema_meta WHERE key='raster_url_key'").fetchone()[0]
    return hmac.new(key.encode(), url.encode(), hashlib.sha256).hexdigest()


def display_url(value: str) -> str:
    """Keep the source URL in Markdown; resolve only the image presentation."""
    if not value or len(value) > 4096 or any(c.isspace() or c in '\\<>"' for c in value):
        return ""
    try:
        url = urlsplit(value)
    except ValueError:
        return ""
    if url.scheme in {"http", "https"} and url.hostname:
        if url.path.lower().endswith((".svg", ".svgz")):
            return ""
        return "/media/_raster?" + urlencode({"url": value, "sig": raster_signature(value)})
    if url.scheme or url.netloc or not value.startswith("/media/") or ".." in url.path:
        return ""
    if _APPROVED.fullmatch(url.path):
        return url.path
    if _RASTER.fullmatch(url.path):
        return url.path + ("?original=1" if url.query == "original=1" else "")
    if re.fullmatch(r"/media/(?:[\w.-]+/)*[\w.-]+\.svg", url.path, re.I | re.ASCII):
        with db() as conn:
            row = conn.execute("SELECT id FROM media WHERE filename=?", (url.path[7:],)).fetchone()
        return f"/media/_svg/{row['id']}" if row else ""
    return ""


class ImageSourceFilter:
    """Bleach token filter; handle Markdown, raw HTML and viewer originals alike."""

    def __init__(self, source):
        self.source = source

    def __iter__(self):
        for token in self.source:
            attrs = token.get("data")
            name = token.get("name")
            if isinstance(attrs, dict) and name in {"a", "img"}:
                title = attrs.get((None, "title"), "")
                viewer = name == "a" and title.split(" ", 1)[0] == "image-viewer"
                if viewer or name == "img":
                    key = (None, "href" if viewer else "src")
                    value = display_url(attrs.pop(key, ""))
                    if value:
                        attrs[key] = value
            yield token
