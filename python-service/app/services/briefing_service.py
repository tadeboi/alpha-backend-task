from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.briefing import Briefing, BriefingMetric, BriefingPoint
from app.schemas.briefing import BriefingCreate


def create_briefing(db: Session, payload: BriefingCreate) -> Briefing:
    briefing = Briefing(
        company_name=payload.companyName.strip(),
        ticker=payload.ticker,
        sector=payload.sector.strip() if payload.sector else None,
        analyst_name=payload.analystName.strip(),
        summary=payload.summary.strip(),
        recommendation=payload.recommendation.strip(),
    )
    db.add(briefing)
    db.flush()  # get ID before adding children

    for i, text in enumerate(payload.keyPoints):
        db.add(BriefingPoint(
            briefing_id=briefing.id,
            point_type="key_point",
            content=text,
            display_order=i,
        ))

    for i, text in enumerate(payload.risks):
        db.add(BriefingPoint(
            briefing_id=briefing.id,
            point_type="risk",
            content=text,
            display_order=i,
        ))

    for i, metric in enumerate(payload.metrics):
        db.add(BriefingMetric(
            briefing_id=briefing.id,
            name=metric.name.strip(),
            value=metric.value.strip(),
            display_order=i,
        ))

    db.commit()
    db.refresh(briefing)
    return briefing


def get_briefing(db: Session, briefing_id: int) -> Briefing | None:
    stmt = select(Briefing).where(Briefing.id == briefing_id)
    return db.scalar(stmt)


def generate_briefing(db: Session, briefing: Briefing, rendered_html: str) -> Briefing:
    briefing.is_generated = True
    briefing.generated_at = datetime.now(timezone.utc)
    briefing.rendered_html = rendered_html
    db.commit()
    db.refresh(briefing)
    return briefing
