from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator

PublishStatus = Literal["draft", "published", "archived"]


def _validate_widget_position(pos: dict[str, Any]) -> dict[str, int]:
    if not isinstance(pos, dict):
        raise ValueError("Widget konumu geçerli bir sözlük (dict) olmalıdır.")
    try:
        x = int(pos.get("x", 0))
        y = int(pos.get("y", 0))
        w = int(pos.get("w", 6))
        h = int(pos.get("h", 4))
    except (TypeError, ValueError) as exc:
        raise ValueError("Widget konum değerleri tam sayı olmalıdır.") from exc

    if not (0 <= x <= 24 and 0 <= y <= 500 and 1 <= w <= 12 and 1 <= h <= 24):
        raise ValueError("Widget konum/boyut değerleri geçerli ızgara sınırları dışında.")
    return {"x": x, "y": y, "w": w, "h": h}


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=256)


class StatusUpdateRequest(BaseModel):
    status: PublishStatus


class FilterCondition(BaseModel):
    column: str = Field(..., min_length=1, max_length=160)
    operator: Literal["eq", "neq", "gt", "gte", "lt", "lte", "between"]
    value: Any
    value_end: Optional[Any] = None


class CrossFilterItem(BaseModel):
    column: str = Field(..., min_length=1, max_length=100)
    value: Any = None
    source_widget_id: Optional[int] = None


class MetricSpec(BaseModel):
    column: str = Field(..., min_length=1, max_length=160)
    aggregation: Literal["SUM", "COUNT", "AVG", "MIN", "MAX"] = "SUM"
    label: Optional[str] = Field(default=None, max_length=120)


class JoinSpec(BaseModel):
    schema_name: str = Field(default="imported_data", min_length=1, max_length=80)
    table_name: str = Field(..., min_length=1, max_length=120)
    join_type: Literal["LEFT", "INNER", "RIGHT"] = "LEFT"
    left_column: str = Field(..., min_length=1, max_length=160)
    right_column: str = Field(..., min_length=1, max_length=120)
    alias: Optional[str] = Field(default=None, max_length=40)


class CalculatedMetricSpec(BaseModel):
    label: str = Field(..., min_length=1, max_length=120)
    left_column: str = Field(..., min_length=1, max_length=160)
    left_agg: Literal["SUM", "COUNT", "AVG", "MIN", "MAX"] = "SUM"
    operator: Literal["ratio_pct", "div", "sub", "add", "mul"] = "ratio_pct"
    right_type: Literal["column", "constant"] = "column"
    right_column: Optional[str] = Field(default=None, max_length=160)
    right_agg: Literal["SUM", "COUNT", "AVG", "MIN", "MAX"] = "SUM"
    right_constant: Optional[float] = None
    use_as_primary: bool = False


class QueryConfig(BaseModel):
    schema_name: str = Field(default="imported_data", min_length=1, max_length=80)
    table_name: str = Field(..., min_length=1, max_length=120)
    joins: list[JoinSpec] = Field(default_factory=list, max_length=3)
    metric_column: str = Field(..., min_length=1, max_length=160)
    aggregation: Literal["SUM", "COUNT", "AVG", "MIN", "MAX"] = "SUM"
    extra_metrics: list[MetricSpec] = Field(default_factory=list, max_length=4)
    calculated_metrics: list[CalculatedMetricSpec] = Field(default_factory=list, max_length=4)
    dimension_column: Optional[str] = Field(default=None, max_length=160)
    date_granularity: Optional[Literal["day", "week", "month", "quarter", "year"]] = None
    series_column: Optional[str] = Field(default=None, max_length=160)
    stacked: bool = False
    date_column: Optional[str] = Field(default=None, max_length=160)
    filters: list[FilterCondition] = Field(default_factory=list, max_length=25)
    sort_by: Optional[str] = Field(default=None, max_length=160)
    sort_dir: Literal["ASC", "DESC"] = "DESC"
    limit: int = Field(default=100, ge=1, le=5000)

    kpi_target: Optional[float] = None
    kpi_unit: Optional[str] = Field(default=None, max_length=32)
    kpi_direction: Literal["higher_is_better", "lower_is_better"] = "higher_is_better"
    kpi_compare_period: bool = False


class ReportPreviewRequest(BaseModel):
    datasource_id: int
    chart_type: Literal["bar", "line", "pie", "table", "kpi", "samsun_map"]
    query_config: QueryConfig
    force_refresh: bool = False


class ReportCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    datasource_id: int
    chart_type: Literal["bar", "line", "pie", "table", "kpi", "samsun_map"]
    query_config: QueryConfig
    department_id: Optional[int] = None
    status: PublishStatus = "draft"


class ReportUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    datasource_id: Optional[int] = None
    chart_type: Optional[Literal["bar", "line", "pie", "table", "kpi", "samsun_map"]] = None
    query_config: Optional[QueryConfig] = None
    department_id: Optional[int] = None
    status: Optional[PublishStatus] = None


class ReportOut(BaseModel):
    id: int
    name: str
    description: Optional[str]
    datasource_id: int
    datasource_name: Optional[str] = None
    chart_type: str
    query_config: dict[str, Any]
    status: str = "published"
    published_at: Optional[datetime] = None
    department_id: Optional[int] = None
    created_by: Optional[int] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ReportExecuteRequest(BaseModel):
    global_date_from: Optional[str] = Field(default=None, max_length=32)
    global_date_to: Optional[str] = Field(default=None, max_length=32)
    force_refresh: bool = False
    cross_filters: list[CrossFilterItem] = Field(default_factory=list, max_length=10)


class ReportDrillDownRequest(BaseModel):
    dimension_value: Any = None
    global_date_from: Optional[str] = Field(default=None, max_length=32)
    global_date_to: Optional[str] = Field(default=None, max_length=32)
    limit: int = Field(default=250, ge=1, le=2000)
    cross_filters: list[CrossFilterItem] = Field(default_factory=list, max_length=10)


class WidgetAddRequest(BaseModel):
    report_id: int
    position: dict[str, int] = Field(default_factory=lambda: {"x": 0, "y": 0, "w": 6, "h": 4})

    @field_validator("position")
    @classmethod
    def check_position(cls, val: dict[str, Any]) -> dict[str, int]:
        return _validate_widget_position(val)


class WidgetLayoutItem(BaseModel):
    widget_id: int
    position: dict[str, int]

    @field_validator("position")
    @classmethod
    def check_position(cls, val: dict[str, Any]) -> dict[str, int]:
        return _validate_widget_position(val)


class DashboardCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    department_id: Optional[int] = None
    status: PublishStatus = "draft"


class DashboardUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    department_id: Optional[int] = None
    status: Optional[PublishStatus] = None