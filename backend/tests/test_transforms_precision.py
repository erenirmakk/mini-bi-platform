from decimal import Decimal
import pandas as pd

from app.connectors import _infer_numeric_sqlalchemy_dtypes, _safe_sql_chunksize
from app.transforms import (
    apply_transform_steps,
    iter_transform_chunks,
    validate_transform_steps,
)


def test_decimal_precision_avoids_float_drift():
    df = pd.DataFrame({
        "tutar_1": ["0.1", "1250.35"],
        "tutar_2": ["0.2", "749.65"],
    })
    steps = validate_transform_steps([
        {"type": "cast_type", "params": {"column": "tutar_1", "target_type": "decimal"}},
        {"type": "cast_type", "params": {"column": "tutar_2", "target_type": "decimal"}},
        {
            "type": "calculated_column",
            "params": {
                "new_column": "toplam",
                "mode": "arithmetic",
                "left_column": "tutar_1",
                "operator": "add",
                "right_type": "column",
                "right_column": "tutar_2",
            },
        },
    ])
    out_df, _ = apply_transform_steps(df, steps)
    assert out_df["toplam"].iloc[0] == Decimal("0.3000")
    assert out_df["toplam"].iloc[1] == Decimal("2000.0000")

    dtypes = _infer_numeric_sqlalchemy_dtypes(out_df)
    assert "toplam" in dtypes


def test_streaming_chunks_preserve_row_counts():
    c1 = pd.DataFrame({"ilce": ["Atakum", "İlkadım"], "butce": [100, 200]})
    c2 = pd.DataFrame({"ilce": ["Canik", "Atakum"], "butce": [300, 400]})
    steps = validate_transform_steps([
        {
            "type": "filter_rows",
            "params": {
                "column": "ilce",
                "operator": "equals",
                "value": "Atakum",
            },
        }
    ])
    stats: dict = {}
    out_chunks = list(iter_transform_chunks(iter([c1, c2]), steps, stats_out=stats))
    combined = pd.concat(out_chunks, ignore_index=True)

    assert len(combined) == 2
    assert stats["step_results"][0]["rows_before"] == 4
    assert stats["loaded_row_count"] == 2
    assert _safe_sql_chunksize(50) == 600