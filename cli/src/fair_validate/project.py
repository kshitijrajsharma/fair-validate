from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)


def yes_or_no(value: object) -> object:
    # YAML 1.1 reads an unquoted Yes or No as a boolean; the app reads it as text.
    return ("Yes" if value else "No") if isinstance(value, bool) else value


Text = Annotated[str, BeforeValidator(yes_or_no), Field(min_length=1)]


class Project(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    question: str
    description: str = ""
    features_source: str
    crs: str | None = None
    imagery_source: str
    features: str
    imagery: str
    max_zoom: int | None = Field(default=None, ge=0, le=26)
    margin: float = Field(default=10, gt=0)
    quality: int | None = Field(default=None, ge=1, le=100)
    swipe: bool = True
    zoom: bool = True
    class_column: str | None = None
    suggestion_column: str | None = None
    suggestion_boxes: str | None = None
    review_by: Literal["feature", "tile"] = "feature"
    tile_zoom: int = Field(default=19, ge=0, le=24)
    answers: list[Text] | None = Field(default=None, min_length=2, max_length=3)
    reasons: list[Text] | None = Field(default=None, min_length=2, max_length=6)
    multiple_reasons: bool = False
    answers_dataset: str | None = Field(default=None, pattern=r"^[\w.-]+/[\w.-]+$")

    @field_validator("answers", "reasons")
    @classmethod
    def texts_differ(cls, texts: list[str] | None) -> list[str] | None:
        if texts and len(set(texts)) < len(texts):
            raise ValueError("each must be different")
        return texts

    @model_validator(mode="after")
    def tile_has_one_colour(self) -> Self:
        if self.review_by == "tile" and self.class_column:
            raise ValueError("class_column needs review_by: feature")
        return self
