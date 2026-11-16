from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class TrashEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, alias_generator=to_camel, populate_by_name=True)

    id: UUID
    kind: Literal["project", "secret"]
    name: str
    project_name: str
    environment: str | None
    requested_by: str
    requested_at: datetime
    reviewed_at: datetime | None
    status: Literal["pending", "restored", "purged"]
