from datetime import datetime
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import re
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from PIL import Image
from pydantic import BaseModel, ConfigDict
from pypdf import PdfReader
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..models import AgentHostedConsent, ResearchAsset, ResearchAssetChunk, User
from ..storage import get_storage_backend

MAX_BYTES = 25 * 1024 * 1024
MAX_PAGES = 100
MAX_PIXELS = 30_000_000
IMAGE_FORMATS = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}
EXTENSIONS = {"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}


class AssetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    label: str
    content_type: str
    size_bytes: int
    checksum: str
    status: str
    failure_detail: str | None
    description: str | None
    page_count: int
    created_at: datetime
    updated_at: datetime


def _scope(actor: User):
    return ResearchAsset.owner_id == actor.id, ResearchAsset.lab_id == actor.lab_id


def list_assets(db: Session, actor: User):
    return list(db.scalars(select(ResearchAsset).where(*_scope(actor)).order_by(ResearchAsset.created_at.desc()).limit(100)))


def get_asset(db: Session, actor: User, asset_id: str) -> ResearchAsset:
    asset = db.scalar(select(ResearchAsset).where(*_scope(actor), ResearchAsset.id == asset_id))
    if asset is None:
        raise HTTPException(404, "Research file not found")
    return asset


def asset_path(asset: ResearchAsset) -> Path:
    path = get_storage_backend().resolve_local_path(asset)
    if path is None or not path.is_file():
        raise HTTPException(404, "The stored research file is unavailable")
    return path


def _extract(content: bytes, content_type: str) -> tuple[list[ResearchAssetChunk], int]:
    try:
        if content_type == "application/pdf":
            if not content.startswith(b"%PDF-"):
                raise HTTPException(422, "This file does not match its PDF format")
            pdf = PdfReader(BytesIO(content), strict=True)
            if pdf.is_encrypted:
                raise HTTPException(422, "Encrypted PDFs are unsupported")
            if not 1 <= len(pdf.pages) <= MAX_PAGES:
                raise HTTPException(422, "PDFs must contain between 1 and 100 pages")
            chunks = []
            for index, page in enumerate(pdf.pages, 1):
                page_text = (page.extract_text() or "").strip()[:16_000]
                chunks.append(ResearchAssetChunk(page=index, extracted_text=page_text, needs_visual_analysis=len(page_text) < 25))
            return chunks, len(chunks)
        with Image.open(BytesIO(content)) as image:
            if IMAGE_FORMATS.get(image.format) != content_type:
                raise HTTPException(422, "This file does not match its declared image format")
            if image.width * image.height > MAX_PIXELS or getattr(image, "n_frames", 1) != 1:
                raise HTTPException(422, "Upload a still image under 30 megapixels")
            image.verify()
        with Image.open(BytesIO(content)) as image:
            image.load()
        return [], 0
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(422, "The research file is corrupt or cannot be processed") from error


def upload_asset(db: Session, actor: User, file: UploadFile) -> ResearchAsset:
    content_type = file.content_type
    if content_type not in EXTENSIONS:
        raise HTTPException(415, "Upload a PDF, PNG, JPEG, or WebP file")
    content = file.file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "Research files must be 25 MB or smaller")
    pages, count = _extract(content, content_type)
    asset_id = f"research-{uuid4().hex}"
    storage = get_storage_backend()
    ref = storage.save_attachment(
        "research", actor.id, asset_id, f"original{EXTENSIONS[content_type]}", content_type, BytesIO(content),
    )
    label = (file.filename or "Research file").replace("\\", "/").rsplit("/", 1)[-1][:180]
    asset = ResearchAsset(
        id=asset_id, owner_id=actor.id, lab_id=actor.lab_id, label=label, content_type=content_type,
        size_bytes=len(content), checksum=sha256(content).hexdigest(), page_count=count,
        status="visual" if not pages or any(chunk.needs_visual_analysis for chunk in pages) else "ready",
        storage_backend=ref.storage_backend, local_path=ref.local_path, chunks=pages,
    )
    try:
        db.add(asset)
        db.commit()
    except Exception:
        db.rollback()
        storage.delete_attachment(asset)
        raise
    return asset


def delete_asset(db: Session, actor: User, asset_id: str):
    asset = get_asset(db, actor, asset_id)
    get_storage_backend().delete_attachment(asset)
    db.delete(asset)
    db.commit()


def reprocess(db: Session, actor: User, asset_id: str) -> ResearchAsset:
    asset = get_asset(db, actor, asset_id)
    try:
        pages, count = _extract(asset_path(asset).read_bytes(), asset.content_type)
    except HTTPException as error:
        asset.status = "failed"
        asset.failure_detail = str(error.detail)
    else:
        asset.chunks.clear()
        db.flush()
        asset.chunks = pages
        asset.page_count = count
        asset.failure_detail = None
        asset.status = "visual" if not pages or any(page.needs_visual_analysis for page in pages) else "ready"
    db.commit()
    return asset


def search_library(db: Session, actor: User, query: str) -> list[dict]:
    words = list(dict.fromkeys(re.findall(r"[a-z0-9-]{2,}", query.casefold())))[:12]
    terms = words or [query.casefold()]
    matches = db.execute(
        select(ResearchAsset, ResearchAssetChunk).outerjoin(ResearchAssetChunk)
        .where(*_scope(actor), ResearchAsset.status != "failed", or_(*(
            column.icontains(term, autoescape=True) for term in terms
            for column in (ResearchAsset.label, ResearchAssetChunk.extracted_text, ResearchAsset.description)
        ))).limit(150)
    ).all()
    ranked = sorted(matches, key=lambda item: -sum(
        word in (item[0].label + (item[1].extracted_text if item[1] else "")).casefold() for word in terms
    ))
    return [
        {"asset_id": asset.id, "label": asset.label, "page": chunk.page if chunk else None,
         "excerpt": chunk.extracted_text[:2500] if chunk else asset.description,
         "visual_analysis": not chunk or chunk.needs_visual_analysis}
        for asset, chunk in ranked[:10]
    ]


def has_consent(db: Session, actor: User, provider: str) -> bool:
    row = db.get(AgentHostedConsent, (actor.id, provider))
    return bool(row and row.allowed)


def set_consent(db: Session, actor: User, provider: str, allowed: bool):
    row = db.get(AgentHostedConsent, (actor.id, provider))
    if row is None:
        row = AgentHostedConsent(user_id=actor.id, provider=provider)
        db.add(row)
    row.allowed = allowed
    db.commit()
