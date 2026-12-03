"""FastAPI app: python -m uvicorn api.main:app"""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from . import settings
from .db import init_db
from .routes import router


@asynccontextmanager
async def lifespan(app):
    init_db()
    settings.DATA_DIR.mkdir(parents=True, exist_ok=True)
    yield


app = FastAPI(title="Estate Data Importer", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def security(request: Request, call_next):
    # CSRF: state-changing API calls must carry a custom header (browsers won't send it cross-site)
    if (request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS")
            and request.headers.get(settings.CSRF_HEADER) != settings.CSRF_VALUE):
        return JSONResponse({"detail": "This request was blocked for security reasons."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
        "frame-ancestors 'none'")
    if request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000"  # browsers must always use https here
    path = request.url.path
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif path.startswith("/assets/") and response.status_code == 200:
        # file names contain a content hash, so a changed file always gets a new name
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        response.headers["Cache-Control"] = "no-cache"  # the page itself: always check for a new version
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    return JSONResponse({"detail": "Some of the information sent wasn't valid. Please check and try again."},
                        status_code=422)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    return JSONResponse({"detail": "Something went wrong on our side. Please try again."}, status_code=500)


app.include_router(router)
# Added last so it runs first: use the visitor's real IP (and https scheme) as passed on by the proxy in front.
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=settings.TRUSTED_PROXIES)

if settings.STATIC_DIR.exists():
    app.mount("/assets", StaticFiles(directory=settings.STATIC_DIR / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        target = (settings.STATIC_DIR / path).resolve()
        if path and target.is_file() and settings.STATIC_DIR.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(settings.STATIC_DIR / "index.html")
