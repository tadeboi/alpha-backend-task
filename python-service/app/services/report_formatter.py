from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.models.briefing import Briefing

_TEMPLATE_DIR = Path(__file__).resolve().parents[1] / "templates"


@dataclass
class MetricViewModel:
    name: str
    value: str


@dataclass
class ReportViewModel:
    title: str
    company_name: str
    ticker: str
    sector: str
    analyst_name: str
    summary: str
    recommendation: str
    key_points: list[str]
    risks: list[str]
    metrics: list[MetricViewModel]
    generated_at: str
    report_date: str


class ReportFormatter:
    def __init__(self) -> None:
        self._env = Environment(
            loader=FileSystemLoader(str(_TEMPLATE_DIR)),
            autoescape=select_autoescape(enabled_extensions=("html", "xml"), default_for_string=True),
        )

    def build_view_model(self, briefing: Briefing) -> ReportViewModel:
        key_points = sorted(
            [p for p in briefing.points if p.point_type == "key_point"],
            key=lambda p: p.display_order,
        )
        risks = sorted(
            [p for p in briefing.points if p.point_type == "risk"],
            key=lambda p: p.display_order,
        )
        metrics = sorted(briefing.metrics, key=lambda m: m.display_order)

        now = datetime.now(timezone.utc)

        return ReportViewModel(
            title=f"Briefing Report: {briefing.company_name} ({briefing.ticker})",
            company_name=briefing.company_name,
            ticker=briefing.ticker,
            sector=briefing.sector,
            analyst_name=briefing.analyst_name,
            summary=briefing.summary,
            recommendation=briefing.recommendation,
            key_points=[p.content for p in key_points],
            risks=[p.content for p in risks],
            metrics=[
                MetricViewModel(name=m.name.title(), value=m.value)
                for m in metrics
            ],
            generated_at=now.strftime("%Y-%m-%d %H:%M:%S UTC"),
            report_date=now.strftime("%B %d, %Y"),
        )

    def render_report(self, briefing: Briefing) -> str:
        vm = self.build_view_model(briefing)
        template = self._env.get_template("briefing_report.html")
        return template.render(report=vm)

    # kept for backward compat with starter
    def render_base(self, title: str, body: str) -> str:
        template = self._env.get_template("base.html")
        return template.render(title=title, body=body, generated_at=self.generated_timestamp())

    @staticmethod
    def generated_timestamp() -> str:
        return datetime.now(timezone.utc).isoformat()
