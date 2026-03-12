from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class MetricInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=120)


class BriefingCreate(BaseModel):
    companyName: str = Field(min_length=1, max_length=200)
    ticker: str = Field(min_length=1, max_length=20)
    sector: str | None = Field(default=None, max_length=120)
    analystName: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=1)
    recommendation: str = Field(min_length=1)
    keyPoints: list[str] = Field(min_length=2)
    risks: list[str] = Field(min_length=1)
    metrics: list[MetricInput] = Field(default_factory=list)

    @field_validator("ticker")
    @classmethod
    def normalize_ticker(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("keyPoints")
    @classmethod
    def validate_key_points(cls, v: list[str]) -> list[str]:
        stripped = [p.strip() for p in v if p.strip()]
        if len(stripped) < 2:
            raise ValueError("At least 2 non-empty key points are required")
        return stripped

    @field_validator("risks")
    @classmethod
    def validate_risks(cls, v: list[str]) -> list[str]:
        stripped = [r.strip() for r in v if r.strip()]
        if len(stripped) < 1:
            raise ValueError("At least 1 non-empty risk is required")
        return stripped

    @field_validator("metrics")
    @classmethod
    def validate_unique_metric_names(cls, v: list[MetricInput]) -> list[MetricInput]:
        names = [m.name.strip().lower() for m in v]
        if len(names) != len(set(names)):
            raise ValueError("Metric names must be unique within the same briefing")
        return v


class MetricRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    value: str
    display_order: int


class BriefingPointRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    point_type: str
    content: str
    display_order: int


class BriefingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    company_name: str
    ticker: str
    sector: str | None
    analyst_name: str
    summary: str
    recommendation: str
    is_generated: bool
    generated_at: datetime | None
    created_at: datetime
    points: list[BriefingPointRead]
    metrics: list[MetricRead]


class GenerateResponse(BaseModel):
    briefing_id: int
    generated_at: str
    message: str
