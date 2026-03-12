from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.briefing import BriefingCreate, BriefingRead, GenerateResponse
from app.services.briefing_service import create_briefing, generate_briefing, get_briefing
from app.services.report_formatter import ReportFormatter

router = APIRouter(prefix="/briefings", tags=["briefings"])

_formatter = ReportFormatter()


@router.post("", response_model=BriefingRead, status_code=status.HTTP_201_CREATED)
def create_briefing_endpoint(
    payload: BriefingCreate,
    db: Annotated[Session, Depends(get_db)],
) -> BriefingRead:
    briefing = create_briefing(db, payload)
    return BriefingRead.model_validate(briefing)


@router.get("/{briefing_id}", response_model=BriefingRead)
def get_briefing_endpoint(
    briefing_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> BriefingRead:
    briefing = get_briefing(db, briefing_id)
    if briefing is None:
        raise HTTPException(status_code=404, detail="Briefing not found")
    return BriefingRead.model_validate(briefing)


@router.post("/{briefing_id}/generate", response_model=GenerateResponse)
def generate_briefing_endpoint(
    briefing_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> GenerateResponse:
    briefing = get_briefing(db, briefing_id)
    if briefing is None:
        raise HTTPException(status_code=404, detail="Briefing not found")

    rendered_html = _formatter.render_report(briefing)
    updated = generate_briefing(db, briefing, rendered_html)

    return GenerateResponse(
        briefing_id=updated.id,
        generated_at=updated.generated_at.isoformat(),  # type: ignore[union-attr]
        message="Report generated successfully",
    )


@router.get("/{briefing_id}/html")
def get_briefing_html(
    briefing_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    briefing = get_briefing(db, briefing_id)
    if briefing is None:
        raise HTTPException(status_code=404, detail="Briefing not found")
    if not briefing.is_generated or not briefing.rendered_html:
        raise HTTPException(status_code=409, detail="Report has not been generated yet. Call POST /briefings/{id}/generate first.")
    return Response(content=briefing.rendered_html, media_type="text/html")
