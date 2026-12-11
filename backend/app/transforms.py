import gc
import re
import uuid
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Iterable, Iterator, Optional

import numpy as np
import pandas as pd

MAX_TRANSFORM_STEPS = 30
DEFAULT_TRANSFORM_CHUNK_SIZE = 10_000

VALID_TRANSFORM_TYPES = frozenset({
    "trim_whitespace",
    "change_case",
    "replace_text",
    "cast_type",
    "fill_null",
    "filter_rows",
    "deduplicate",
    "rename_column",
    "drop_columns",
    "calculated_column",
})

STEP_LABELS = {
    "trim_whitespace": "Boşlukları Temizle",
    "change_case": "Büyük / Küçük Harf Dönüştür",
    "replace_text": "Metin Bul ve Değiştir",
    "cast_type": "Veri Tipi Dönüştür",
    "fill_null": "Boş (NULL) Değerleri Doldur",
    "filter_rows": "Satırları Filtrele",
    "deduplicate": "Tekrarlayan Satırları Kaldır",
    "rename_column": "Sütun Adını Değiştir",
    "drop_columns": "Sütunları Kaldır",
    "calculated_column": "Hesaplanmış Sütun Ekle",
}


def _safe_col_identifier(raw: str, prefix: str = "col") -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", str(raw).strip().lower())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"{prefix}_{cleaned}"
    return cleaned[:60]


def _tr_upper(val: Any) -> Any:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return val
    return str(val).replace("i", "İ").replace("ı", "I").upper()


def _tr_lower(val: Any) -> Any:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return val
    return str(val).replace("İ", "i").replace("I", "ı").lower()


def _tr_title(val: Any) -> Any:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return val
    words = str(val).split(" ")
    out_words: list[str] = []
    for w in words:
        if not w:
            out_words.append("")
        else:
            out_words.append(_tr_upper(w[0]) + _tr_lower(w[1:]))
    return " ".join(out_words)


def _clean_numeric_string(val: Any) -> Optional[str]:
    if val is None:
        return None
    if isinstance(val, Decimal):
        return str(val) if val.is_finite() else None
    if isinstance(val, (int, np.integer)):
        return str(int(val))
    if isinstance(val, (float, np.floating)):
        if np.isnan(val) or np.isinf(val):
            return None
        return str(float(val))
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "nan", "-"):
        return None
    s = re.sub(r"[₺$€£%\s]", "", s)
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    return s or None


def _parse_tr_decimal_value(val: Any) -> Optional[Decimal]:
    """Finansal ve sayısal metinleri kayan nokta sapması olmadan Decimal olarak ayrıştırır."""
    cleaned = _clean_numeric_string(val)
    if cleaned is None:
        return None
    try:
        dec = Decimal(cleaned)
        return dec if dec.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def _parse_tr_number_value(val: Any) -> Optional[float]:
    dec = _parse_tr_decimal_value(val)
    return float(dec) if dec is not None else None


def _parse_tr_decimal_series(series: pd.Series) -> pd.Series:
    return series.apply(_parse_tr_decimal_value)


def _parse_tr_number_series(series: pd.Series) -> pd.Series:
    return series.apply(_parse_tr_number_value).astype("float64")


def _parse_tr_date_series(series: pd.Series, date_format: Optional[str] = None) -> pd.Series:
    if date_format and date_format.strip():
        parsed = pd.to_datetime(series, format=date_format.strip(), errors="coerce")
        return parsed.dt.tz_localize(None) if getattr(parsed.dt, "tz", None) else parsed

    s_clean = series.apply(lambda x: str(x).strip() if x is not None and not pd.isna(x) else None)
    parsed_iso = pd.to_datetime(s_clean, errors="coerce", format="mixed", dayfirst=False)
    parsed_tr = pd.to_datetime(s_clean, errors="coerce", format="mixed", dayfirst=True)

    has_dot_or_slash = s_clean.dropna().str.contains(r"^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}", regex=True).any()
    chosen = parsed_tr if (has_dot_or_slash or parsed_tr.notna().sum() > parsed_iso.notna().sum()) else parsed_iso
    if getattr(chosen.dt, "tz", None) is not None:
        chosen = chosen.dt.tz_localize(None)
    return chosen


def _parse_bool_value(val: Any) -> Optional[bool]:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return None
    if isinstance(val, (bool, np.bool_)):
        return bool(val)
    low = _tr_lower(str(val).strip())
    if low in ("true", "1", "1.0", "evet", "yes", "var", "aktif", "doğru", "dogru"):
        return True
    if low in ("false", "0", "0.0", "hayır", "hayir", "no", "yok", "pasif", "yanlış", "yanlis"):
        return False
    return None


def validate_transform_steps(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """İstemciden gelen dönüşüm adımlarını doğrular ve normalize eder."""
    if not isinstance(steps, list):
        raise ValueError("Dönüşüm adımları liste formatında olmalıdır.")
    if len(steps) > MAX_TRANSFORM_STEPS:
        raise ValueError(f"Tek bir tabloya en fazla {MAX_TRANSFORM_STEPS} dönüşüm adımı eklenebilir.")

    normalized: list[dict[str, Any]] = []
    for idx, raw_step in enumerate(steps):
        if not isinstance(raw_step, dict):
            raise ValueError(f"{idx + 1}. dönüşüm adımı geçersiz nesne formatında.")
        step_type = str(raw_step.get("type") or "").strip()
        if step_type not in VALID_TRANSFORM_TYPES:
            raise ValueError(f"Desteklenmeyen dönüşüm adımı türü: '{step_type}'")

        params = raw_step.get("params")
        if not isinstance(params, dict):
            params = {}

        step_id = str(raw_step.get("id") or f"step_{uuid.uuid4().hex[:8]}").strip()[:40]
        enabled = bool(raw_step.get("enabled", True))

        if step_type == "trim_whitespace":
            cols = [str(c).strip() for c in (params.get("columns") or []) if str(c).strip()]
            clean_params = {"columns": cols}

        elif step_type == "change_case":
            col = str(params.get("column") or "").strip()
            case_type = str(params.get("case_type") or "title").strip()
            if not col:
                raise ValueError("Büyük/küçük harf adımı için hedef sütun seçilmelidir.")
            if case_type not in ("upper", "lower", "title"):
                raise ValueError("Geçersiz harf dönüşüm biçimi ('upper', 'lower' veya 'title').")
            clean_params = {"column": col, "case_type": case_type}

        elif step_type == "replace_text":
            col = str(params.get("column") or "").strip()
            find_str = str(params.get("find") or "")
            replace_str = str(params.get("replace") or "")
            if not col or find_str == "":
                raise ValueError("Metin değiştirme adımı için sütun ve aranacak değer girilmelidir.")
            if len(find_str) > 200 or len(replace_str) > 200:
                raise ValueError("Aranacak veya değiştirilecek metin en fazla 200 karakter olabilir.")
            clean_params = {
                "column": col,
                "find": find_str,
                "replace": replace_str,
                "match_case": bool(params.get("match_case", False)),
                "use_regex": bool(params.get("use_regex", False)),
            }

        elif step_type == "cast_type":
            col = str(params.get("column") or "").strip()
            target_type = str(params.get("target_type") or "").strip()
            if not col:
                raise ValueError("Veri tipi dönüşümü için sütun seçilmelidir.")
            if target_type not in ("number", "decimal", "numeric", "integer", "date", "text", "boolean"):
                raise ValueError(f"Geçersiz hedef veri tipi: '{target_type}'")
            date_format = str(params.get("date_format") or "").strip() or None
            clean_params = {"column": col, "target_type": target_type, "date_format": date_format}

        elif step_type == "fill_null":
            col = str(params.get("column") or "").strip()
            strategy = str(params.get("strategy") or "value").strip()
            if not col:
                raise ValueError("Boş değer doldurma adımı için sütun seçilmelidir.")
            if strategy not in ("value", "mean", "median", "zero"):
                raise ValueError("Geçersiz doldurma stratejisi.")
            clean_params = {
                "column": col,
                "strategy": strategy,
                "fill_value": params.get("fill_value", ""),
            }

        elif step_type == "filter_rows":
            col = str(params.get("column") or "").strip()
            op = str(params.get("operator") or "").strip()
            valid_ops = (
                "not_empty", "is_empty", "equals", "not_equals",
                "contains", "not_contains", "gt", "gte", "lt", "lte",
            )
            if not col or op not in valid_ops:
                raise ValueError("Satır filtreleme adımı için geçerli sütun ve koşul seçilmelidir.")
            clean_params = {"column": col, "operator": op, "value": params.get("value")}

        elif step_type == "deduplicate":
            cols = [str(c).strip() for c in (params.get("columns") or []) if str(c).strip()]
            keep = str(params.get("keep") or "first").strip()
            if keep not in ("first", "last"):
                keep = "first"
            clean_params = {"columns": cols, "keep": keep}

        elif step_type == "rename_column":
            col = str(params.get("column") or "").strip()
            new_name_raw = str(params.get("new_name") or "").strip()
            if not col or not new_name_raw:
                raise ValueError("Sütun yeniden adlandırma için kaynak ve yeni ad girilmelidir.")
            clean_params = {"column": col, "new_name": _safe_col_identifier(new_name_raw, "col")}

        elif step_type == "drop_columns":
            cols = [str(c).strip() for c in (params.get("columns") or []) if str(c).strip()]
            if not cols:
                raise ValueError("Kaldırılacak en az bir sütun seçilmelidir.")
            clean_params = {"columns": cols}

        elif step_type == "calculated_column":
            new_col_raw = str(params.get("new_column") or "").strip()
            mode = str(params.get("mode") or "arithmetic").strip()
            if not new_col_raw:
                raise ValueError("Hesaplanmış sütun için yeni sütun adı girilmelidir.")
            new_col = _safe_col_identifier(new_col_raw, "calc")

            if mode == "arithmetic":
                left_col = str(params.get("left_column") or "").strip()
                op = str(params.get("operator") or "add").strip()
                right_type = str(params.get("right_type") or "column").strip()
                if not left_col or op not in ("add", "sub", "mul", "div"):
                    raise ValueError("Aritmetik hesaplama için sol sütun ve işlem seçilmelidir.")
                if right_type == "column":
                    right_col = str(params.get("right_column") or "").strip()
                    if not right_col:
                        raise ValueError("Aritmetik işlem için sağ sütun seçilmelidir.")
                    clean_params = {
                        "new_column": new_col,
                        "mode": "arithmetic",
                        "left_column": left_col,
                        "operator": op,
                        "right_type": "column",
                        "right_column": right_col,
                    }
                else:
                    dec_const = _parse_tr_decimal_value(params.get("right_value"))
                    if dec_const is None:
                        raise ValueError("Sabit değer geçerli bir sayı olmalıdır.")
                    clean_params = {
                        "new_column": new_col,
                        "mode": "arithmetic",
                        "left_column": left_col,
                        "operator": op,
                        "right_type": "constant",
                        "right_value": float(dec_const),
                    }
            elif mode == "concat":
                cols = [str(c).strip() for c in (params.get("columns") or []) if str(c).strip()]
                if len(cols) < 2:
                    raise ValueError("Metin birleştirme için en az iki sütun seçilmelidir.")
                sep = str(params.get("separator") if params.get("separator") is not None else " ")
                clean_params = {
                    "new_column": new_col,
                    "mode": "concat",
                    "columns": cols,
                    "separator": sep[:20],
                }
            elif mode in ("extract_year", "extract_month"):
                src_col = str(params.get("source_column") or "").strip()
                if not src_col:
                    raise ValueError("Tarihten yıl/ay çıkarma için kaynak tarih sütunu seçilmelidir.")
                clean_params = {
                    "new_column": new_col,
                    "mode": mode,
                    "source_column": src_col,
                }
            else:
                raise ValueError(f"Geçersiz hesaplanmış sütun modu: '{mode}'")

        normalized.append({
            "id": step_id,
            "type": step_type,
            "enabled": enabled,
            "params": clean_params,
        })

    return normalized


def _decimal_arithmetic_row(
    left_val: Optional[Decimal],
    right_val: Optional[Decimal],
    op: str,
) -> Optional[Decimal]:
    if left_val is None or right_val is None:
        return None
    if op == "add":
        res = left_val + right_val
    elif op == "sub":
        res = left_val - right_val
    elif op == "mul":
        res = left_val * right_val
    else:
        if right_val == Decimal("0"):
            return None
        res = left_val / right_val
    return res.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _execute_single_step(
    df: pd.DataFrame,
    step: dict[str, Any],
    *,
    dedup_seen: Optional[set[tuple[Any, ...]]] = None,
    precomputed_stats: Optional[dict[str, Decimal]] = None,
) -> tuple[pd.DataFrame, Optional[str]]:
    """Tek bir dönüşüm adımını DataFrame (veya chunk) üzerine bellek dostu biçimde uygular."""
    stype = step["type"]
    p = step.get("params") or {}

    if stype == "trim_whitespace":
        target_cols = p.get("columns") or list(df.select_dtypes(include=["object", "string"]).columns)
        valid_cols = [c for c in target_cols if c in df.columns]
        if not valid_cols:
            return df, "Hedef metin sütunu bulunamadı."
        for col in valid_cols:
            df[col] = df[col].apply(
                lambda x: re.sub(r"\s+", " ", str(x)).strip()
                if x is not None and not (isinstance(x, float) and np.isnan(x))
                else x
            )
        return df, None

    if stype == "change_case":
        col = p.get("column")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        case_type = p.get("case_type", "title")
        fn = _tr_upper if case_type == "upper" else (_tr_lower if case_type == "lower" else _tr_title)
        df[col] = df[col].apply(fn)
        return df, None

    if stype == "replace_text":
        col = p.get("column")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        find_str = p.get("find", "")
        replace_str = p.get("replace", "")
        match_case = bool(p.get("match_case", False))
        use_regex = bool(p.get("use_regex", False))

        flags = 0 if match_case else re.IGNORECASE
        pattern_str = find_str if use_regex else re.escape(find_str)
        try:
            compiled = re.compile(pattern_str, flags=flags)
        except re.error as exc:
            raise ValueError(f"Geçersiz düzenli ifade (regex): {exc}") from exc

        df[col] = df[col].apply(
            lambda x: compiled.sub(replace_str, str(x))
            if x is not None and not (isinstance(x, float) and np.isnan(x))
            else x
        )
        return df, None

    if stype == "cast_type":
        col = p.get("column")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        target_type = p.get("target_type")
        if target_type in ("decimal", "numeric"):
            df[col] = _parse_tr_decimal_series(df[col])
        elif target_type == "number":
            df[col] = _parse_tr_number_series(df[col])
        elif target_type == "integer":
            dec_s = _parse_tr_decimal_series(df[col])
            df[col] = dec_s.apply(
                lambda d: int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                if d is not None
                else pd.NA
            ).astype("Int64")
        elif target_type == "date":
            df[col] = _parse_tr_date_series(df[col], p.get("date_format"))
        elif target_type == "boolean":
            df[col] = df[col].apply(_parse_bool_value)
        elif target_type == "text":
            df[col] = df[col].apply(
                lambda x: None if x is None or (isinstance(x, float) and np.isnan(x)) else str(x)
            )
        return df, None

    if stype == "fill_null":
        col = p.get("column")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        strategy = p.get("strategy", "value")
        empty_mask = df[col].isna() | (df[col].astype(str).str.strip() == "")
        if strategy == "zero":
            df.loc[empty_mask, col] = Decimal("0") if df[col].dtype == object else 0
        elif strategy in ("mean", "median"):
            step_id = str(step.get("id") or "")
            stat_dec = precomputed_stats.get(step_id) if precomputed_stats else None
            if stat_dec is None:
                valid_decs = [d for d in _parse_tr_decimal_series(df[col]) if d is not None]
                if valid_decs:
                    if strategy == "mean":
                        stat_dec = (sum(valid_decs, Decimal("0")) / Decimal(len(valid_decs))).quantize(
                            Decimal("0.0001"), rounding=ROUND_HALF_UP
                        )
                    else:
                        sorted_d = sorted(valid_decs)
                        mid = len(sorted_d) // 2
                        raw_med = (
                            sorted_d[mid]
                            if len(sorted_d) % 2 == 1
                            else (sorted_d[mid - 1] + sorted_d[mid]) / Decimal("2")
                        )
                        stat_dec = raw_med.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
            if stat_dec is not None:
                df.loc[empty_mask, col] = stat_dec
        else:
            fill_val = p.get("fill_value", "")
            df.loc[empty_mask, col] = fill_val
        return df, None

    if stype == "filter_rows":
        col = p.get("column")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        op = p.get("operator")
        val = p.get("value")
        s = df[col]

        if op == "not_empty":
            mask = s.notna() & (s.astype(str).str.strip() != "") & (s.astype(str).str.lower() != "none")
            return df.loc[mask], None
        if op == "is_empty":
            mask = s.isna() | (s.astype(str).str.strip() == "") | (s.astype(str).str.lower() == "none")
            return df.loc[mask], None

        val_str = "" if val is None else str(val).strip()
        if op in ("equals", "not_equals"):
            s_norm = s.apply(lambda x: "" if x is None or pd.isna(x) else _tr_lower(str(x).strip()))
            target_low = _tr_lower(val_str)
            mask = (s_norm == target_low) if op == "equals" else (s_norm != target_low)
            return df.loc[mask], None

        if op in ("contains", "not_contains"):
            s_norm = s.apply(lambda x: "" if x is None or pd.isna(x) else _tr_lower(str(x)))
            target_low = _tr_lower(val_str)
            has_sub = s_norm.str.contains(re.escape(target_low), regex=True, na=False)
            mask = has_sub if op == "contains" else (~has_sub)
            return df.loc[mask], None

        if op in ("gt", "gte", "lt", "lte"):
            threshold_dec = _parse_tr_decimal_value(val)
            if threshold_dec is None:
                raise ValueError(f"Sayısal filtre karşılaştırması için geçersiz değer: '{val}'")
            dec_s = _parse_tr_decimal_series(s)
            if op == "gt":
                mask = dec_s.apply(lambda d: d is not None and d > threshold_dec)
            elif op == "gte":
                mask = dec_s.apply(lambda d: d is not None and d >= threshold_dec)
            elif op == "lt":
                mask = dec_s.apply(lambda d: d is not None and d < threshold_dec)
            else:
                mask = dec_s.apply(lambda d: d is not None and d <= threshold_dec)
            return df.loc[mask], None

        return df, None

    if stype == "deduplicate":
        cols = [c for c in (p.get("columns") or []) if c in df.columns]
        subset = cols if cols else list(df.columns)
        keep = p.get("keep", "first")
        if dedup_seen is None:
            return df.drop_duplicates(subset=subset, keep=keep), None

        # Chunk-aware streaming tekilleştirme
        keep_mask: list[bool] = []
        for row_vals in df[subset].itertuples(index=False, name=None):
            norm_key = tuple(
                None if (v is None or (isinstance(v, float) and np.isnan(v))) else str(v)
                for v in row_vals
            )
            if norm_key in dedup_seen:
                keep_mask.append(False)
            else:
                dedup_seen.add(norm_key)
                keep_mask.append(True)
        return df.loc[keep_mask], None

    if stype == "rename_column":
        col = p.get("column")
        new_name = _safe_col_identifier(p.get("new_name", ""), "col")
        if col not in df.columns:
            return df, f"'{col}' sütunu bulunamadı."
        if col == new_name:
            return df, None
        if new_name in df.columns:
            return df, f"'{new_name}' adlı sütun zaten mevcut olduğu için yeniden adlandırma atlandı."
        return df.rename(columns={col: new_name}), None

    if stype == "drop_columns":
        cols = [c for c in (p.get("columns") or []) if c in df.columns]
        if not cols:
            return df, "Kaldırılacak sütun bulunamadı."
        if len(cols) >= len(df.columns):
            raise ValueError("Tablodaki tüm sütunlar kaldırılamaz; en az bir sütun kalmalıdır.")
        return df.drop(columns=cols), None

    if stype == "calculated_column":
        new_col = _safe_col_identifier(p.get("new_column", "calc"), "calc")
        mode = p.get("mode", "arithmetic")

        if mode == "arithmetic":
            left_col = p.get("left_column")
            if left_col not in df.columns:
                return df, f"'{left_col}' sütunu bulunamadı."
            left_dec_s = _parse_tr_decimal_series(df[left_col])
            op = p.get("operator", "add")

            if p.get("right_type") == "column":
                right_col = p.get("right_column")
                if right_col not in df.columns:
                    return df, f"'{right_col}' sütunu bulunamadı."
                right_dec_s = _parse_tr_decimal_series(df[right_col])
                df[new_col] = [
                    _decimal_arithmetic_row(l_val, r_val, op)
                    for l_val, r_val in zip(left_dec_s, right_dec_s)
                ]
            else:
                right_dec = _parse_tr_decimal_value(p.get("right_value", 0))
                df[new_col] = [
                    _decimal_arithmetic_row(l_val, right_dec, op)
                    for l_val in left_dec_s
                ]
            return df, None

        if mode == "concat":
            cols = [c for c in (p.get("columns") or []) if c in df.columns]
            if len(cols) < 2:
                return df, "Birleştirilecek sütunlardan bazıları bulunamadı."
            sep = str(p.get("separator") if p.get("separator") is not None else " ")
            str_parts = [
                df[c].apply(lambda x: "" if x is None or pd.isna(x) else str(x).strip())
                for c in cols
            ]
            combined = str_parts[0]
            for part in str_parts[1:]:
                combined = combined + sep + part
            df[new_col] = combined.str.strip()
            return df, None

        if mode in ("extract_year", "extract_month"):
            src_col = p.get("source_column")
            if src_col not in df.columns:
                return df, f"'{src_col}' sütunu bulunamadı."
            dt_series = _parse_tr_date_series(df[src_col], None)
            if mode == "extract_year":
                df[new_col] = dt_series.dt.year.astype("Int64")
            else:
                df[new_col] = dt_series.dt.month.astype("Int64")
            return df, None

    return df, None


def iter_transform_chunks(
    chunks: Iterable[pd.DataFrame],
    steps: Optional[list[dict[str, Any]]],
    stats_out: Optional[dict[str, Any]] = None,
) -> Iterator[pd.DataFrame]:
    """
    DataFrame parçalarını (chunk) tam tablo kopyası almadan akış (streaming) halinde dönüştürür.
    """
    active_steps = steps or []
    step_states: list[dict[str, Any]] = []
    dedup_sets: dict[str, set[tuple[Any, ...]]] = {}

    for idx, step in enumerate(active_steps):
        stype = str(step.get("type") or "")
        step_id = str(step.get("id") or f"step_{idx + 1}")
        enabled = bool(step.get("enabled", True))
        step_states.append({
            "id": step_id,
            "type": stype,
            "label": STEP_LABELS.get(stype, stype),
            "enabled": enabled,
            "status": "skipped" if not enabled else "ok",
            "rows_before": 0,
            "rows_after": 0,
            "warning": None,
        })
        if enabled and stype == "deduplicate":
            dedup_sets[step_id] = set()

    total_out_rows = 0
    for chunk in chunks:
        if chunk is None or chunk.empty:
            continue
        working = chunk
        for idx, step in enumerate(active_steps):
            st = step_states[idx]
            rows_before = int(len(working))
            st["rows_before"] += rows_before

            if not st["enabled"]:
                st["rows_after"] += rows_before
                continue

            step_id = st["id"]
            working, warning = _execute_single_step(
                working,
                step,
                dedup_seen=dedup_sets.get(step_id),
            )
            rows_after = int(len(working))
            st["rows_after"] += rows_after
            if warning and not st["warning"]:
                st["status"] = "warning"
                st["warning"] = warning

            if working.empty:
                break

        if not working.empty:
            total_out_rows += int(len(working))
            yield working

        gc.collect()

    if total_out_rows == 0 and any(s["enabled"] for s in step_states):
        first_emptying = next(
            (s for s in step_states if s["enabled"] and s["rows_before"] > 0 and s["rows_after"] == 0),
            None,
        )
        if first_emptying:
            raise ValueError(
                f"'{first_emptying['label']}' adımı sonrasında tabloda hiç satır kalmadı. "
                "Lütfen filtre koşulunu kontrol edin."
            )
        raise ValueError("Dönüşüm adımları sonrasında tabloda hiç satır kalmadı.")

    if stats_out is not None:
        stats_out["step_results"] = step_states
        stats_out["loaded_row_count"] = total_out_rows


def apply_transform_steps(
    df: pd.DataFrame,
    steps: Optional[list[dict[str, Any]]],
    chunk_size: int = DEFAULT_TRANSFORM_CHUNK_SIZE,
) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """
    Ham DataFrame üzerine aktif dönüşüm adımlarını bellek kontrollü chunk'lar halinde uygular.
    Dönüş: (işlenmiş_df, adım_raporları)
    """
    if not steps:
        return df, []

    stats: dict[str, Any] = {}
    if len(df) <= chunk_size:
        chunks_iter: Iterable[pd.DataFrame] = [df.copy()]
    else:
        chunks_iter = (
            df.iloc[start : start + chunk_size].copy()
            for start in range(0, len(df), chunk_size)
        )

    processed_chunks = list(iter_transform_chunks(chunks_iter, steps, stats_out=stats))
    if not processed_chunks:
        raise ValueError("Dönüşüm adımları sonrasında tabloda hiç satır kalmadı.")

    result_df = (
        processed_chunks[0]
        if len(processed_chunks) == 1
        else pd.concat(processed_chunks, ignore_index=True)
    )
    return result_df, stats.get("step_results", [])