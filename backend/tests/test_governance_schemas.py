import pytest
from pydantic import ValidationError

from app.audit import can_access_scoped_resource
from app.models import User
from app.report_schemas import QueryConfig, WidgetAddRequest
from app.security import ensure_can_manage_scoped_resource


def test_department_scope_isolation():
    analyst = User(
        id=10,
        email="analist@kurum.gov.tr",
        full_name="Birim Analisti",
        role="analyst",
        department_id=5,
        is_active=True,
    )
    allowed_ids = {5, 6}

    assert can_access_scoped_resource(analyst, 5, allowed_ids) is True
    assert can_access_scoped_resource(analyst, 99, allowed_ids) is False
    # Kurum geneli (department_id=None) kaynaklar okunabilir ama admin olmayanlarca düzenlenemez
    assert can_access_scoped_resource(analyst, None, allowed_ids) is True

    with pytest.raises(Exception):
        ensure_can_manage_scoped_resource(analyst, None, created_by=1, allowed_department_ids=allowed_ids)


def test_widget_position_bounds_validation():
    valid = WidgetAddRequest(report_id=1, position={"x": 0, "y": 4, "w": 6, "h": 4})
    assert valid.position["w"] == 6

    with pytest.raises(ValidationError):
        WidgetAddRequest(report_id=1, position={"x": 0, "y": 0, "w": 20, "h": 4})


def test_query_config_rejects_excessive_limits():
    with pytest.raises(ValidationError):
        QueryConfig(table_name="satislar", metric_column="tutar", limit=50_000)