"""Request structure; scientific value handling stays in analyze()."""
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class AnalysisInput(BaseModel):
    age: float = Field(ge=18, le=100, allow_inf_nan=False)
    sex: Literal["female", "male"]
    # Preserve the existing conservative behavior: null/non-numeric biomarker
    # values are ignored by finite_number(), rather than imputed or coerced here.
    biomarkers: dict[str, Any] = Field(default_factory=dict)
    unit_errors: dict[str, Any] = Field(default_factory=dict)

    @field_validator("biomarkers", mode="before")
    @classmethod
    def empty_biomarkers(cls, value):
        return {} if value is None else value

    @field_validator("unit_errors", mode="before")
    @classmethod
    def confirmed_unit_errors(cls, value):
        return value if isinstance(value, dict) else {}
