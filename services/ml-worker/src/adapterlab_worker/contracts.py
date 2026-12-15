from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class JobStreamMessage(BaseModel):
    job_id: str = Field(alias="jobId")
    schema_version: int = Field(alias="schemaVersion", ge=1)
    created_at: str = Field(alias="createdAt")
    event_type: Literal["JOB_SUBMITTED", "JOB_CANCEL_REQUESTED"] = Field(alias="eventType")

    model_config = {"populate_by_name": True}
