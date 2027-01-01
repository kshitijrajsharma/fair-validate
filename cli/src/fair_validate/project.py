import re
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)


def yes_or_no(value: object) -> object:
    # YAML 1.1 reads an unquoted Yes or No as a boolean; the app reads it as text.
    return ("Yes" if value else "No") if isinstance(value, bool) else value


MAP_SETTINGS = {
    "features",
    "imagery",
    "crs",
    "max_zoom",
    "margin_meters",
    "color_by",
    "model_areas",
    "review_by",
    "tile_zoom",
}

Text = Annotated[str, BeforeValidator(yes_or_no), Field(min_length=1)]


class Project(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Text
    question: Text
    instructions: str = ""
    credit: str = ""
    photos: str = ""
    keep_location: bool = False
    features: str = ""
    crs: str | None = None
    imagery: str = ""
    max_zoom: int | None = Field(default=None, ge=0, le=26)
    margin_meters: float = Field(default=10, gt=0)
    quality: int | None = Field(default=None, ge=1, le=100)
    allow_swipe: bool = True
    allow_zoom: bool = True
    color_by: str | None = None
    model_answer: str | None = None
    model_areas: str | None = None
    review_by: Literal["feature", "tile"] = "feature"
    tile_zoom: int = Field(default=19, ge=0, le=24)
    answers: list[Text] | None = Field(default=None, min_length=2, max_length=3)
    reasons: list[Text] | None = Field(default=None, min_length=2, max_length=6)
    multiple_reasons: bool = False
    save_answers_to: str | None = None

    @field_validator("save_answers_to")
    @classmethod
    def names_a_dataset(cls, name: str | None) -> str | None:
        if name is not None and not re.fullmatch(r"[\w.-]+/[\w.-]+", name):
            raise ValueError("write a Hugging Face dataset as name/dataset")
        return name

    @field_validator("answers", "reasons")
    @classmethod
    def texts_differ(cls, texts: list[str] | None) -> list[str] | None:
        if texts and len(set(texts)) < len(texts):
            raise ValueError("each must be different")
        return texts

    @model_validator(mode="after")
    def settings_fit_together(self) -> Self:
        if not self.photos and not (self.features and self.imagery):
            raise ValueError("set features and imagery, or photos")
        refused = self.model_fields_set & MAP_SETTINGS
        if self.photos and refused:
            raise ValueError(f"{', '.join(sorted(refused))} can't be used with photos")
        by_tile = self.review_by == "tile"
        needs = {
            "keep_location": ("photos", bool(self.photos)),
            "tile_zoom": ("review_by: tile", by_tile),
            "margin_meters": ("review_by: feature", not by_tile),
            "color_by": ("review_by: feature", not by_tile),
            "multiple_reasons": ("reasons", bool(self.reasons)),
        }
        for setting, (need, met) in needs.items():
            if setting in self.model_fields_set and getattr(self, setting) and not met:
                raise ValueError(f"{setting} needs {need}")
        return self


def explain(error: ValidationError) -> str:
    """One plain line for each problem in the project file."""
    lines = []
    for problem in error.errors():
        unknown = problem["type"] == "extra_forbidden"
        text = "is not a setting" if unknown else problem["msg"].removeprefix("Value error, ")
        lines.append(": ".join([*map(str, problem["loc"][:1]), text]))
    return "\n".join(lines)
