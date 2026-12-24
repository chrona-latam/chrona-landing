"""Registro único de relojes (clock_registry.json) con métricas leídas de su archivo fuente.

Ninguna métrica se escribe a mano: cada una sale de la fila indicada en
``metric.source``. Si el archivo o la fila no existen, queda como "pendiente".
Este módulo solo describe y resume relojes por separado; nunca los combina.
"""
from __future__ import annotations

import copy
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REGISTRY_PATH = Path(__file__).resolve().parent / "clock_registry.json"
PENDING = "pendiente"


def _es_number(value: float, decimals: int) -> str:
    """Formato es-CL: coma decimal y punto de miles."""
    text = f"{value:,.{decimals}f}"
    return text.replace(",", "\0").replace(".", ",").replace("\0", ".")


def _read_row(path: Path, selector: dict) -> dict | None:
    if not path.is_file():
        return None
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if all(row.get(key) == value for key, value in selector.items()):
                return row
    return None


def resolve_metric(metric: dict, root: Path = ROOT) -> dict:
    """Completa la métrica con los valores de su archivo fuente, o la marca pendiente."""
    source = metric["source"]
    resolved = {key: value for key, value in metric.items() if not key.endswith("_template")}
    resolved["source"] = {"path": source["path"], "row": dict(source["row"])}
    row = _read_row(root / source["path"], source["row"])
    values = {}
    if row is not None:
        try:
            values = {name: float(row[column]) for name, column in source["columns"].items()}
        except (KeyError, TypeError, ValueError):
            values = {}
    if not values:
        resolved.update(status=PENDING, value=None, display=PENDING, detail=None)
        return resolved
    decimals = metric["decimals"]
    formatted = {
        name: _es_number(value, 0 if name in {"n", "events"} else decimals)
        for name, value in values.items()
    }
    resolved.update(
        status="disponible",
        value=values["value"],
        value_display=formatted["value"],
        values=values,
        display=metric["display_template"].format(**formatted),
        detail=metric["detail_template"].format(**formatted),
    )
    return resolved


def load_registry(path: Path = REGISTRY_PATH, root: Path = ROOT) -> dict:
    raw = json.loads(path.read_text(encoding="utf-8"))
    clocks = sorted(raw["clocks"], key=lambda clock: clock["order"])
    if [clock["order"] for clock in clocks] != list(range(1, len(clocks) + 1)):
        raise ValueError("El orden de los relojes debe ser 1..n sin huecos")
    if clocks[0]["id"] != "phenoage":
        raise ValueError("PhenoAge debe ir primero en el registro de relojes")
    registry = {key: value for key, value in raw.items() if key not in {"clocks", "_comment"}}
    registry["clocks"] = [
        {**clock, "metric": resolve_metric(clock["metric"], root)} for clock in clocks
    ]
    return registry


def check_requirements(registry: dict, expected: dict) -> None:
    """Falla si los campos declarados no coinciden con los que exige cada evaluador."""
    for clock in registry["clocks"]:
        if clock["id"] in expected and tuple(clock["requirement"]["fields"]) != tuple(expected[clock["id"]]):
            raise ValueError(f"Requisitos de {clock['id']} no coinciden con su evaluador")


def clock_by_id(registry: dict, clock_id: str) -> dict:
    return next(clock for clock in registry["clocks"] if clock["id"] == clock_id)


def public_registry(registry: dict) -> dict:
    return copy.deepcopy(registry)


def clock_summary(clock: dict, result: dict | None, labels: dict) -> dict:
    """Resume un reloj por separado para method_comparison; no mira los otros relojes."""
    spec = clock["result"]
    value = result.get(spec["value"]) if result else None
    available = value is not None
    if available and spec.get("display"):
        display = f"{result[spec['display']]} años"
    elif available:
        display = f"{_es_number(value, 1)} años"
    else:
        display = "No disponible"
    missing = []
    if result and not available:
        for key in spec["missing"]:
            missing.extend(result.get(key) or [])
    out_of_range = (result or {}).get("out_of_model_range") or []
    return {
        "id": clock["id"],
        "order": clock["order"],
        "method": clock["name"],
        "objective": clock["question"],
        "inputs": clock["requires"],
        "result": value,
        "result_display": display,
        "delta": result.get(spec["delta"]) if available else None,
        "status": "disponible" if available else "no disponible",
        "missing": missing,
        "missing_labels": [labels.get(field, field) for field in missing],
        "unavailable_text": None if available else clock["result"]["unavailable_text"],
        "out_of_model_range": bool(out_of_range),
        "evidence": clock["evidence"],
        "metric": {
            key: clock["metric"].get(key)
            for key in ("kind", "status", "display", "detail", "warning", "source")
        },
        "limit": clock["limit"],
    }


def method_comparison(registry: dict, results: dict, labels: dict) -> list[dict]:
    return [
        clock_summary(clock, results.get(clock["result"]["field"]), labels)
        for clock in registry["clocks"]
    ]
