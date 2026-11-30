"""Display unmodified media-library SVG bytes only while their approval matches."""

import hashlib
from xml.parsers import expat

from fastapi import HTTPException, Response

from .storage import StorageError, StorageMissing, get_storage

MAX_SVG_BYTES = 8 * 1024 * 1024


def _read_svg(filename: str) -> bytes:
    storage = get_storage()
    data = bytearray()
    try:
        if storage.size(filename) > MAX_SVG_BYTES:
            raise HTTPException(413, "可展示的 SVG 最大为 8 MiB")
        for chunk in storage.stream(filename):
            if len(data) + len(chunk) > MAX_SVG_BYTES:
                raise HTTPException(413, "可展示的 SVG 最大为 8 MiB")
            data.extend(chunk)
    except StorageMissing as exc:
        raise HTTPException(404, "文件不存在") from exc
    except StorageError as exc:
        raise HTTPException(502, "读取 SVG 失败") from exc
    return bytes(data)


def approval_digest(filename: str) -> str:
    data = _read_svg(filename)
    parser = expat.ParserCreate(namespace_separator=" ")
    root = None

    def element(name, _attrs):
        nonlocal root
        if root is None:
            root = name

    def reject_doctype(*_args):
        raise ValueError("DTD")

    parser.StartElementHandler = element
    parser.StartDoctypeDeclHandler = reject_doctype
    try:
        parser.Parse(data, True)
    except (expat.ExpatError, ValueError) as exc:
        raise HTTPException(422, "需要有效的 SVG 文档，且不能包含 DTD") from exc
    if root != "http://www.w3.org/2000/svg svg":
        raise HTTPException(422, "文件不是 SVG 文档")
    return hashlib.sha256(data).hexdigest()


def approved_response(filename: str, digest: str) -> Response:
    data = _read_svg(filename)
    if hashlib.sha256(data).hexdigest() != digest:
        raise HTTPException(404, "文件已更换，需要重新批准", headers={"Cache-Control": "no-store"})
    return Response(
        data,
        media_type="image/svg+xml",
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; "
            "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        },
    )
