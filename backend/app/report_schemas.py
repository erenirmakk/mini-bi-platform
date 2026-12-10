from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

PublishStatus = Literal["draft", "published", "archived"]


class LoginRequest(BaseModel):
    email: str
    password: str


class StatusUpdateRequest(BaseModel):
    status: PublishStatus


class FilterCondition(BaseModel):
    column: str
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
    schema_name: str = "imported_data"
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
    schema_name: str = "imported_data"
    table_name: str
    joins: list[JoinSpec] = Field(default_factory=list, max_length=3)
    metric_column: str
    aggregation: Literal["SUM", "COUNT", "AVG", "MIN", "MAX"] = "SUM"
    extra_metrics: list[MetricSpec] = Field(default_factory=list, max_length=4)
    calculated_metrics: list[CalculatedMetricSpec] = Field(default_factory=list, max_length=4)
    dimension_column: Optional[str] = None
    date_granularity: Optional[Literal["day", "week", "month", "quarter", "year"]] = None
    series_column: Optional[str] = None
    stacked: bool = False
    date_column: Optional[str] = None
    filters: list[FilterCondition] = Field(default_factory=list)
    sort_by: Optional[str] = None
    sort_dir: Literal["ASC", "DESC"] = "DESC"
    limit: int = Field(default=100, ge=1, le=5000)

    kpi_target: Optional[float] = None
    kpi_unit: Optional[str] = None
    kpi_direction: Literal["higher_is_better", "lower_is_better"] = "higher_is_better"
    kpi_compare_period: bool = False


class ReportPreviewRequest(BaseModel):
    datasource_id: int
    chart_type: Literal["bar", "line", "pie", "table", "kpi", "samsun_map"]
    query_config: QueryConfig
    force_refresh: bool = False


class ReportCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    datasource_id: int
    chart_type: Literal["bar", "line", "pie", "table", "kpi", "samsun_map"]
    query_config: QueryConfig
    department_id: Optional[int] = None
    status: PublishStatus = "draft"


class ReportUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = None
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
    global_date_from: Optional[str] = None
    global_date_to: Optional[str] = None
    force_refresh: bool = False
    cross_filters: list[CrossFilterItem] = Field(default_factory=list)


class ReportDrillDownRequest(BaseModel):
    dimension_value: Any = None
    global_date_from: Optional[str] = None
    global_date_to: Optional[str] = None
    limit: int = Field(default=250, ge=1, le=2000)
    cross_filters: list[CrossFilterItem] = Field(default_factory=list)


class WidgetAddRequest(BaseModel):
    report_id: int
    position: dict[str, int] = Field(default_factory=lambda: {"x": 0, "y": 0, "w": 6, "h": 4})


class WidgetLayoutItem(BaseModel):
    widget_id: int
    position: dict[str, int]


class DashboardCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    department_id: Optional[int] = None
    status: PublishStatus = "draft"


class DashboardUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = None
    department_id: Optional[int] = None
    status: Optional[PublishStatus] = None