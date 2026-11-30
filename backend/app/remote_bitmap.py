"""Fetch only signed public HTTP(S) image URLs and return verified bitmap content."""

import hmac
import io
import ipaddress
import socket
import threading
import time
from urllib.parse import urljoin, urlsplit, urlunsplit

import urllib3
from fastapi import HTTPException, Response
from PIL import Image

from .image_sources import raster_signature

_LIMIT = 12 * 1024 * 1024
_SLOTS = threading.BoundedSemaphore(3)


def _public_address(host: str, port: int) -> str:
    # Use the validated IPv4 literal for the actual connection (no second DNS lookup).
    answers = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
    addresses = [ipaddress.IPv4Address(entry[4][0]) for entry in answers]
    if not addresses or any(not ip.is_global or ip.is_multicast for ip in addresses):
        raise ValueError("non-public address")
    return str(addresses[0])


def _fetch(url: str) -> bytes:
    deadline = time.monotonic() + 12
    for _ in range(4):
        target = urlsplit(url)
        host = target.hostname
        tls = target.scheme == "https"
        port = 443 if tls else 80
        if (
            target.scheme not in {"http", "https"}
            or not host
            or target.username is not None
            or target.port not in (None, port)
            or "%" in host
        ):
            raise ValueError("unsupported URL")
        host = host.encode("idna").decode("ascii")
        address = _public_address(host, port)
        pool = (
            urllib3.HTTPSConnectionPool(address, port, server_hostname=host, assert_hostname=host)
            if tls
            else urllib3.HTTPConnectionPool(address, port)
        )
        try:
            path = urlunsplit(("", "", target.path or "/", target.query, ""))
            with pool.urlopen(
                "GET",
                path,
                headers={"Host": host, "Accept-Encoding": "identity"},
                timeout=urllib3.Timeout(connect=3, read=3),
                retries=False,
                redirect=False,
                preload_content=False,
            ) as res:
                if res.status in {301, 302, 303, 307, 308} and res.headers.get("Location"):
                    url = urljoin(url, res.headers["Location"])
                    continue
                if (
                    res.status != 200
                    or res.headers.get("Content-Encoding", "identity") != "identity"
                ):
                    raise ValueError("invalid image response")
                data = bytearray()
                while chunk := res.read1(65536, decode_content=False):
                    if len(data) + len(chunk) > _LIMIT or time.monotonic() > deadline:
                        raise ValueError("image limit")
                    data.extend(chunk)
                return bytes(data)
        finally:
            pool.close()
    raise ValueError("redirect limit")


def bitmap_response(url: str, signature: str) -> Response:
    if not hmac.compare_digest(raster_signature(url), signature):
        raise HTTPException(404, "图片地址无效")
    if not _SLOTS.acquire(blocking=False):
        raise HTTPException(503, "图片服务繁忙", headers={"Retry-After": "2"})
    try:
        data = _fetch(url)
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP", "GIF", "AVIF"]) as img:
            if img.width * img.height > 16_000_000:
                raise ValueError("pixel limit")
            mime = Image.MIME[img.format]
            img.verify()
        # Preserve animations and original quality only after verifying the raster format.
        return Response(
            data,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "public, max-age=3600",
                "Content-Security-Policy": "sandbox; default-src 'none'",
            },
        )
    except (
        OSError,
        ValueError,
        SyntaxError,
        urllib3.exceptions.HTTPError,
        Image.DecompressionBombError,
    ) as exc:
        raise HTTPException(415, "无法载入外部位图") from exc
    finally:
        _SLOTS.release()
