from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator


def answer_text(value: object) -> object:
    # YAML 1.1 reads an unquoted Yes or No as a boolean; the app reads it as text.
    return ("Yes" if value else "No") if isinstance(value, bool) else value


Answer = Annotated[str, BeforeValidator(answer_text), Field(min_length=1)]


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
    answers: list[Answer] | None = Field(default=None, min_length=2, max_length=3)
    answers_dataset: str | None = Field(default=None, pattern=r"^[\w.-]+/[\w.-]+$")

    @field_validator("answers")
    @classmethod
    def answers_differ(cls, answers: list[str] | None) -> list[str] | None:
        if answers and len(set(answers)) < len(answers):
            raise ValueError("each answer must be different")
        return answers
