from pydantic import BaseModel


class MediaInfoResponse(BaseModel):
    path: str
    name: str
    size: int
    kind: str
    duration: float | None = None
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    video_codec: str | None = None
    audio_codec: str | None = None
    sample_rate: int | None = None
