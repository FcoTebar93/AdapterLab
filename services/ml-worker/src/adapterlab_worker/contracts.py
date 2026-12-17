from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class JobStreamMessage(BaseModel):
    job_id: str = Field(alias="jobId")
    schema_version: int = Field(alias="schemaVersion", ge=1)
    created_at: str = Field(alias="createdAt")
    event_type: Literal["JOB_SUBMITTED", "JOB_CANCEL_REQUESTED"] = Field(alias="eventType")

    model_config = {"populate_by_name": True}


class LoraAdapterConfig(BaseModel):
    method: Literal["LORA"]
    rank: int = Field(ge=1, le=256)
    alpha: int = Field(ge=1, le=1024)
    dropout: float = Field(ge=0, le=1)
    target_modules: list[str] = Field(alias="targetModules", min_length=1)
    bias: Literal["none", "all", "lora_only"]
    modules_to_save: list[str] = Field(alias="modulesToSave")

    model_config = {"populate_by_name": True}


class QuantizationConfig(BaseModel):
    mode: Literal["NONE", "4BIT_NF4"]
    compute_dtype: str | None = Field(default=None, alias="computeDtype")
    double_quant: bool | None = Field(default=None, alias="doubleQuant")

    model_config = {"populate_by_name": True}


class OptimizationConfig(BaseModel):
    learning_rate: float = Field(alias="learningRate", gt=0)
    epochs: float = Field(gt=0)
    per_device_train_batch_size: int = Field(alias="perDeviceTrainBatchSize", ge=1, le=64)
    gradient_accumulation_steps: int = Field(alias="gradientAccumulationSteps", ge=1, le=256)
    max_seq_length: int = Field(alias="maxSeqLength", ge=32, le=8192)
    warmup_ratio: float = Field(alias="warmupRatio", ge=0, le=1)
    weight_decay: float = Field(alias="weightDecay", ge=0)
    lr_scheduler_type: str = Field(alias="lrSchedulerType", min_length=1)
    gradient_checkpointing: bool = Field(alias="gradientCheckpointing")
    logging_steps: int = Field(alias="loggingSteps", ge=1)
    eval_steps: int | None = Field(default=None, alias="evalSteps")
    save_steps: int | None = Field(default=None, alias="saveSteps")
    max_steps: int | None = Field(default=None, alias="maxSteps")

    model_config = {"populate_by_name": True}


class TrainingRunConfig(BaseModel):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    training_method: Literal["SFT"] = Field(alias="trainingMethod")
    adapter_method: Literal["LORA"] = Field(alias="adapterMethod")
    quantization_mode: Literal["NONE", "4BIT_NF4"] = Field(alias="quantizationMode")
    preset: Literal["QUICK", "BALANCED", "CUSTOM"]
    seed: int = Field(ge=0)
    adapter_name: str = Field(alias="adapterName", min_length=1, max_length=160)
    adapter: LoraAdapterConfig
    quantization: QuantizationConfig
    optimization: OptimizationConfig

    model_config = {"populate_by_name": True}


class TrainingJobSpec(BaseModel):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    kind: Literal["TRAINING"]
    job_id: str = Field(alias="jobId")
    project_id: str = Field(alias="projectId")
    training_run_id: str = Field(alias="trainingRunId")
    base_model: dict[str, Any] = Field(alias="baseModel")
    dataset: dict[str, Any]
    config: TrainingRunConfig
    output: dict[str, Any]

    model_config = {"populate_by_name": True}

    @field_validator("base_model")
    @classmethod
    def _validate_base_model(cls, value: dict[str, Any]) -> dict[str, Any]:
        if value.get("trustRemoteCode") is not False:
            raise ValueError("trustRemoteCode must be false")
        if value.get("provider") != "HUGGING_FACE":
            raise ValueError("Only HUGGING_FACE provider is supported")
        required = ("id", "modelId", "revision")
        missing = [key for key in required if not value.get(key)]
        if missing:
            raise ValueError(f"baseModel missing required fields: {', '.join(missing)}")
        return value

    @field_validator("dataset")
    @classmethod
    def _validate_dataset(cls, value: dict[str, Any]) -> dict[str, Any]:
        required = (
            "datasetId",
            "datasetVersionId",
            "schemaType",
            "contentFingerprint",
            "trainStorageKey",
            "trainRowCount",
        )
        missing = [key for key in required if key not in value or value[key] in (None, "")]
        if missing:
            raise ValueError(f"dataset missing required fields: {', '.join(missing)}")
        if int(value["trainRowCount"]) < 1:
            raise ValueError("dataset.trainRowCount must be >= 1")
        return value

    @field_validator("output")
    @classmethod
    def _validate_output(cls, value: dict[str, Any]) -> dict[str, Any]:
        if not value.get("adapterRootKey"):
            raise ValueError("output.adapterRootKey is required")
        return value


class EvaluationRunConfig(BaseModel):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    seed: int = Field(ge=0)
    max_samples: int = Field(alias="maxSamples", ge=1, le=500)
    max_new_tokens: int = Field(alias="maxNewTokens", ge=1, le=2048)
    temperature: float = Field(ge=0, le=2)
    top_p: float = Field(alias="topP", ge=0, le=1)
    do_sample: bool = Field(alias="doSample")
    compatibility_mode: bool = Field(alias="compatibilityMode")
    compute_loss: bool = Field(alias="computeLoss")

    model_config = {"populate_by_name": True}


class EvaluationJobSpec(BaseModel):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    kind: Literal["EVALUATION"]
    job_id: str = Field(alias="jobId")
    project_id: str = Field(alias="projectId")
    evaluation_run_id: str = Field(alias="evaluationRunId")
    base_model: dict[str, Any] = Field(alias="baseModel")
    adapter: dict[str, Any]
    dataset: dict[str, Any]
    config: EvaluationRunConfig
    output: dict[str, Any]

    model_config = {"populate_by_name": True}

    @field_validator("base_model")
    @classmethod
    def _validate_base_model(cls, value: dict[str, Any]) -> dict[str, Any]:
        if value.get("trustRemoteCode") is not False:
            raise ValueError("trustRemoteCode must be false")
        if value.get("provider") != "HUGGING_FACE":
            raise ValueError("Only HUGGING_FACE provider is supported")
        required = ("id", "modelId", "revision")
        missing = [key for key in required if not value.get(key)]
        if missing:
            raise ValueError(f"baseModel missing required fields: {', '.join(missing)}")
        return value

    @field_validator("adapter")
    @classmethod
    def _validate_adapter(cls, value: dict[str, Any]) -> dict[str, Any]:
        required = (
            "adapterId",
            "adapterVersionId",
            "versionNumber",
            "rootStorageKey",
            "expectedBaseModelId",
            "expectedBaseRevision",
        )
        missing = [key for key in required if key not in value or value[key] in (None, "")]
        if missing:
            raise ValueError(f"adapter missing required fields: {', '.join(missing)}")
        return value

    @field_validator("dataset")
    @classmethod
    def _validate_dataset(cls, value: dict[str, Any]) -> dict[str, Any]:
        required = (
            "datasetId",
            "datasetVersionId",
            "schemaType",
            "contentFingerprint",
            "evalStorageKey",
            "rowCount",
        )
        missing = [key for key in required if key not in value or value[key] in (None, "")]
        if missing:
            raise ValueError(f"dataset missing required fields: {', '.join(missing)}")
        if int(value["rowCount"]) < 1:
            raise ValueError("dataset.rowCount must be >= 1")
        schema_type = value.get("schemaType")
        if schema_type not in {"CONVERSATIONAL", "PROMPT_COMPLETION"}:
            raise ValueError(f"Unsupported dataset schemaType: {schema_type}")
        return value

    @field_validator("output")
    @classmethod
    def _validate_output(cls, value: dict[str, Any]) -> dict[str, Any]:
        if not value.get("reportKey"):
            raise ValueError("output.reportKey is required")
        return value
