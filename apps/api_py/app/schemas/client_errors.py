from typing import Any, Dict, Literal, Optional

from pydantic import BaseModel, Field


class ClientErrorReport(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    source: Literal["api", "render", "runtime"]
    path: str = Field(default="", max_length=250)
    requestId: Optional[str] = Field(default=None, max_length=80)
    componentStack: Optional[str] = Field(default=None, max_length=2000)
    metadata: Dict[str, Any] = Field(default_factory=dict)
