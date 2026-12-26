from pydantic import BaseModel, ConfigDict, Field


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
