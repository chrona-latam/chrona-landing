"""HTTP limits and in-memory PDF uploads for the local ASGI server."""
from fastapi import HTTPException, Request
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

MAX_REQUEST_BYTES = 10 * 1024 * 1024


class LocalAPIMiddleware:
    """Bound the actual body (including chunked uploads), then replay it in memory."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_private(message: Message):
            if message["type"] == "http.response.start" and scope["path"].startswith("/api/"):
                headers = [(k, v) for k, v in message.get("headers", [])
                           if k.lower() not in (b"cache-control", b"pragma")]
                message = {**message, "headers": headers + [
                    (b"cache-control", b"no-store, max-age=0"), (b"pragma", b"no-cache")
                ]}
            await send(message)

        async def reject(status: int, error: str):
            await JSONResponse({"error": error}, status_code=status)(scope, receive, send_private)

        for name, value in scope.get("headers", []):
            if name.lower() == b"content-length":
                try:
                    length = int(value)
                    if length < 0:
                        raise ValueError
                except ValueError:
                    await reject(400, "Longitud de solicitud inválida")
                    return
                if length > MAX_REQUEST_BYTES:
                    await reject(413, "La solicitud supera el límite de 10 MB")
                    return

        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                await reject(413, "La solicitud supera el límite de 10 MB")
                return
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay, send_private)


class MemoryMultipartParser(MultiPartParser):
    # Starlette normally spills files >1 MB to disk. The middleware bounds the
    # entire request first, so this threshold keeps every accepted PDF in RAM.
    spool_max_size = MAX_REQUEST_BYTES + 1


async def read_pdf_upload(request: Request) -> bytes:
    if not request.headers.get("content-type", "").lower().startswith("multipart/form-data"):
        raise HTTPException(400, "PDF requerido")
    try:
        form = await MemoryMultipartParser(
            request.headers, request.stream(), max_files=1, max_fields=10
        ).parse()
    except (MultiPartException, ValueError):
        raise HTTPException(400, "Formulario PDF inválido") from None
    try:
        upload = form.get("file")
        if not isinstance(upload, UploadFile) or not upload.filename:
            raise HTTPException(400, "PDF requerido")
        return await upload.read()
    finally:
        await form.close()
