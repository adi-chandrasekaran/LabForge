from fastapi import APIRouter, Depends, File, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from .database import get_db
from .deps import get_current_user
from .services import research_assets as assets

router = APIRouter(prefix="/api/v1/agent/research-assets", tags=["research-assets"])


@router.get("", response_model=list[assets.AssetRead])
def list_research_files(db: Session = Depends(get_db)):
    return assets.list_assets(db, get_current_user(db))


@router.post("", response_model=assets.AssetRead, status_code=201)
def upload_research_file(file: UploadFile = File(...), db: Session = Depends(get_db)):
    return assets.upload_asset(db, get_current_user(db), file)


@router.get("/{asset_id}", response_model=assets.AssetRead)
def read_research_file(asset_id: str, db: Session = Depends(get_db)):
    return assets.get_asset(db, get_current_user(db), asset_id)


@router.get("/{asset_id}/content")
def read_file_content(asset_id: str, db: Session = Depends(get_db)):
    asset = assets.get_asset(db, get_current_user(db), asset_id)
    return FileResponse(
        assets.asset_path(asset), media_type=asset.content_type, filename=asset.label,
        content_disposition_type="inline", headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/{asset_id}/reprocess", response_model=assets.AssetRead)
def reprocess_research_file(asset_id: str, db: Session = Depends(get_db)):
    return assets.reprocess(db, get_current_user(db), asset_id)


@router.delete("/{asset_id}", status_code=204, response_class=Response)
def delete_research_file(asset_id: str, db: Session = Depends(get_db)):
    assets.delete_asset(db, get_current_user(db), asset_id)
    return Response(status_code=204)
