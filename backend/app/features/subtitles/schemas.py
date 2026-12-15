from pathlib import Path
from typing import Literal
from pydantic import BaseModel, Field


ExportMode = Literal["srt", "mov", "both"]
AnimationType = Literal["none", "popup", "bounce", "marker"]
WhisperModelSize = Literal["tiny", "base", "small", "medium", "large-v3-turbo"]


class SubtitleWord(BaseModel):
    text: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    highlight: bool = False
    marker: bool = False


class SubtitleSegment(BaseModel):
    id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    text: str
    words: list[SubtitleWord] = Field(default_factory=list)


class SubtitleStyle(BaseModel):
    preset_name: str = "Pop Yellow"
    font_family: str = "Arial"
    font_size: int = Field(default=62, ge=16, le=180)
    primary_color: str = "#FFFFFF"
    highlight_color: str = "#FACC15"
    outline_color: str = "#000000"
    outline_width: float = Field(default=3.0, ge=0.0, le=14.0)
    alignment: int = Field(default=2, ge=1, le=9)
    pos_x: float = Field(default=0.5, ge=0.0, le=1.0)
    pos_y: float = Field(default=0.84, ge=0.0, le=1.0)
    animation_type: AnimationType = "popup"


class SubtitleDraft(BaseModel):
    version: int = 1
    source_path: str
    duration: float = Field(default=0.0, ge=0.0)
    language: str = "auto"
    model: str = "small"
    canvas_width: int = Field(default=1920, ge=360, le=3840)
    canvas_height: int = Field(default=1080, ge=360, le=3840)
    fps: int = Field(default=30, ge=24, le=60)
    style: SubtitleStyle = Field(default_factory=SubtitleStyle)
    segments: list[SubtitleSegment] = Field(default_factory=list)


class TranscribeRequest(BaseModel):
    source_path: str = Field(..., min_length=1)
    target_folder: str = ""
    output_stem: str = ""
    model: WhisperModelSize = "small"
    language: str = "auto"
    max_words_per_cue: int = Field(default=5, ge=1, le=16)
    export_mode: ExportMode = "srt"
    canvas_width: int = Field(default=1920, ge=360, le=3840)
    canvas_height: int = Field(default=1080, ge=360, le=3840)
    fps: int = Field(default=30, ge=24, le=60)
    style: SubtitleStyle = Field(default_factory=SubtitleStyle)


class SaveDraftRequest(BaseModel):
    draft_path: str = Field(..., min_length=1)
    draft: SubtitleDraft


class ExportSubtitlesRequest(BaseModel):
    draft_path: str = ""
    draft: SubtitleDraft | None = None
    target_folder: str = ""
    output_stem: str = ""
    export_mode: ExportMode = "both"


class SubtitlePresetCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    font_family: str = "Arial"
    font_size: int = Field(default=58, ge=16, le=180)
    primary_color: str = "#FFFFFF"
    highlight_color: str = "#FACC15"
    outline_color: str = "#000000"
    outline_width: float = Field(default=3.0, ge=0.0, le=14.0)
    alignment: int = Field(default=2, ge=1, le=9)
    pos_x: float = Field(default=0.5, ge=0.0, le=1.0)
    pos_y: float = Field(default=0.85, ge=0.0, le=1.0)
    animation_type: AnimationType = "popup"
