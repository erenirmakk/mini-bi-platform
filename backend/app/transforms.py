import re
import uuid
from typing import Any, Optional

import numpy as np
import pandas as pd

MAX_TRANSFORM_STEPS = 30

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


def _parse_tr_number_value(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float, np.number)):
        if pd.isna(val):
            return None
        return float(val)
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "nan", "-"):
        return None
    # Para birimi, yüzde ve boşlukları temizle
    s = re.sub(r"[₺$€£%\s]", "", s)
    if "," in s and "." in s:
        # 1.250,75 -> 1250.75 (veya ABD formatı 1,250.75)
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        num = float(s)
        return None if np.isnan(num) or np.isinf(num) else num
    except ValueError:
        return None


def _parse_tr_number_series(series: pd.Series) -> pd.Series:
    return series.apply(_parse_tr_number_value).astype("float64")


def _parse_tr_date_series(series: pd.Series, date_format: Optional[str] = None) -> pd.Series:
    if date_format and date_format.strip():
        parsed = pd.to_datetime(series, format=date_format.strip(), errors="coerce")
        return parsed.dt.tz_localize(None) if getattr(parsed.dt, "tz", None) else parsed

    # Önce ISO / standart formatı dene, başarısız olanlar için dayfirst=True (DD.MM.YYYY / DD/MM/YYYY) dene
    s_clean = series.apply(lambda x: str(x).strip() if x is not None and not pd.isna(x) else None)
    parsed_iso = pd.to_datetime(s_clean, errors="coerce", format="mixed", dayfirst=False)
    parsed_tr = pd.to_datetime(s_clean, errors="coerce", format="mixed", dayfirst=True)

    # Eğer Türkiye formatı (DD.MM.YYYY vb.) daha fazla veya eşit geçerli tarih üretiyorsa onu tercih et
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
            if target_type not in ("number", "integer", "date", "text", "boolean"):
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
                    try:
                        right_val = float(params.get("right_value"))
                    except (TypeError, ValueError):
                        raise ValueError("Sabit değer geçerli bir sayı olmalıdır.")
                    clean_params = {
                        "new_column": new_col,
                        "mode": "arithmetic",
                        "left_column": left_col,
                        "operator": op,
                        "right_type": "constant",
                        "right_value": right_val,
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


def _execute_single_step(df: pd.DataFrame, step: dict[str, Any]) -> tuple[pd.DataFrame, Optional[str]]:
    """Tek bir dönüşüm adımını DataFrame üzerine uygular; sütun bulunamazsa uyarı döner."""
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
        if target_type == "number":
            df[col] = _parse_tr_number_series(df[col])
        elif target_type == "integer":
            nums = _parse_tr_number_series(df[col])
            df[col] = nums.round().astype("Int64")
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
        # Boş stringleri de null kabul et
        empty_mask = df[col].isna() | (df[col].astype(str).str.strip() == "")
        if strategy == "zero":
            df.loc[empty_mask, col] = 0
        elif strategy in ("mean", "median"):
            num_s = _parse_tr_number_series(df[col])
            stat_val = float(num_s.mean()) if strategy == "mean" else float(num_s.median())
            if not np.isnan(stat_val):
                df.loc[empty_mask, col] = round(stat_val, 4)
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
            return df[mask].copy(), None
        if op == "is_empty":
            mask = s.isna() | (s.astype(str).str.strip() == "") | (s.astype(str).str.lower() == "none")
            return df[mask].copy(), None

        val_str = "" if val is None else str(val).strip()
        if op in ("equals", "not_equals"):
            s_norm = s.apply(lambda x: "" if x is None or pd.isna(x) else _tr_lower(str(x).strip()))
            target_low = _tr_lower(val_str)
            mask = (s_norm == target_low) if op == "equals" else (s_norm != target_low)
            return df[mask].copy(), None

        if op in ("contains", "not_contains"):
            s_norm = s.apply(lambda x: "" if x is None or pd.isna(x) else _tr_lower(str(x)))
            target_low = _tr_lower(val_str)
            has_sub = s_norm.str.contains(re.escape(target_low), regex=True, na=False)
            mask = has_sub if op == "contains" else (~has_sub)
            return df[mask].copy(), None

        if op in ("gt", "gte", "lt", "lte"):
            threshold = _parse_tr_number_value(val)
            if threshold is None:
                raise ValueError(f"Sayısal filtre karşılaştırması için geçersiz değer: '{val}'")
            num_s = _parse_tr_number_series(s)
            if op == "gt":
                mask = num_s > threshold
            elif op == "gte":
                mask = num_s >= threshold
            elif op == "lt":
                mask = num_s < threshold
            else:
                mask = num_s <= threshold
            return df[mask.fillna(False)].copy(), None

        return df, None

    if stype == "deduplicate":
        cols = [c for c in (p.get("columns") or []) if c in df.columns]
        subset = cols if cols else None
        keep = p.get("keep", "first")
        return df.drop_duplicates(subset=subset, keep=keep).copy(), None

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
            left_num = _parse_tr_number_series(df[left_col])
            if p.get("right_type") == "column":
                right_col = p.get("right_column")
                if right_col not in df.columns:
                    return df, f"'{right_col}' sütunu bulunamadı."
                right_num = _parse_tr_number_series(df[right_col])
            else:
                right_num = float(p.get("right_value", 0))

            op = p.get("operator", "add")
            if op == "add":
                res = left_num + right_num
            elif op == "sub":
                res = left_num - right_num
            elif op == "mul":
                res = left_num * right_num
            else:
                if isinstance(right_num, pd.Series):
                    safe_right = right_num.replace(0, np.nan)
                    res = left_num / safe_right
                else:
                    res = np.nan if right_num == 0 else (left_num / right_num)
            df[new_col] = pd.Series(res, index=df.index).round(4)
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


def apply_transform_steps(
    df: pd.DataFrame,
    steps: Optional[list[dict[str, Any]]],
) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """
    Ham DataFrame üzerine sırayla aktif dönüşüm adımlarını uygular.
    Dönüş: (işlenmiş_df, adım_raporları)
    """
    working = df.copy()
    step_reports: list[dict[str, Any]] = []

    if not steps:
        return working, step_reports

    for idx, step in enumerate(steps):
        stype = str(step.get("type") or "")
        step_id = str(step.get("id") or f"step_{idx + 1}")
        label = STEP_LABELS.get(stype, stype)
        enabled = bool(step.get("enabled", True))
        rows_before = int(len(working))

        if not enabled:
            step_reports.append({
                "id": step_id,
                "type": stype,
                "label": label,
                "enabled": False,
                "status": "skipped",
                "rows_before": rows_before,
                "rows_after": rows_before,
                "warning": None,
            })
            continue

        working, warning = _execute_single_step(working, step)
        rows_after = int(len(working))
        if working.empty:
            raise ValueError(
                f"{idx + 1}. adım ('{label}') sonrasında tabloda hiç satır kalmadı. Lütfen filtre koşulunu kontrol edin."
            )

        step_reports.append({
            "id": step_id,
            "type": stype,
            "label": label,
            "enabled": True,
            "status": "warning" if warning else "ok",
            "rows_before": rows_before,
            "rows_after": rows_after,
            "warning": warning,
        })

    return working, step_reports