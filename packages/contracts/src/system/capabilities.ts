import { Type, type Static } from '@sinclair/typebox';

export const GpuDeviceSchema = Type.Object(
  {
    index: Type.Integer({ minimum: 0 }),
    name: Type.String(),
    totalMemoryMb: Type.Union([Type.Number(), Type.Null()]),
    computeCapability: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const HardwareCapabilitiesSchema = Type.Object(
  {
    os: Type.Object(
      {
        platform: Type.String(),
        release: Type.String(),
        arch: Type.String(),
      },
      { additionalProperties: false },
    ),
    cpu: Type.Object(
      {
        model: Type.Union([Type.String(), Type.Null()]),
        physicalCores: Type.Union([Type.Integer(), Type.Null()]),
        logicalCores: Type.Integer({ minimum: 1 }),
      },
      { additionalProperties: false },
    ),
    memory: Type.Object(
      {
        totalMb: Type.Number({ minimum: 0 }),
        availableMb: Type.Union([Type.Number(), Type.Null()]),
      },
      { additionalProperties: false },
    ),
    python: Type.Object(
      {
        version: Type.String(),
        executable: Type.String(),
      },
      { additionalProperties: false },
    ),
    torch: Type.Object(
      {
        available: Type.Boolean(),
        version: Type.Union([Type.String(), Type.Null()]),
        cudaBuild: Type.Union([Type.String(), Type.Null()]),
      },
      { additionalProperties: false },
    ),
    cuda: Type.Object(
      {
        available: Type.Boolean(),
        deviceCount: Type.Integer({ minimum: 0 }),
        reasonUnavailable: Type.Union([Type.String(), Type.Null()]),
        devices: Type.Array(GpuDeviceSchema),
      },
      { additionalProperties: false },
    ),
    probedAt: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const EngineCapabilitySchema = Type.Object(
  {
    id: Type.String(),
    label: Type.String(),
    available: Type.Boolean(),
    notes: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const ComputeTargetSummarySchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    name: Type.String(),
    providerType: Type.Union([Type.Literal('LOCAL'), Type.Literal('REMOTE_AGENT')]),
    status: Type.Union([
      Type.Literal('AVAILABLE'),
      Type.Literal('BUSY'),
      Type.Literal('OFFLINE'),
      Type.Literal('DISABLED'),
      Type.Literal('REVOKED'),
    ]),
    lastHeartbeatAt: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  },
  { additionalProperties: false },
);

export const SystemCapabilitiesResponseSchema = Type.Object(
  {
    hardware: Type.Union([HardwareCapabilitiesSchema, Type.Null()]),
    computeTarget: Type.Union([ComputeTargetSummarySchema, Type.Null()]),
    engines: Type.Array(EngineCapabilitySchema),
    notes: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

export const LocalHeartbeatRequestSchema = Type.Object(
  {
    capabilities: HardwareCapabilitiesSchema,
    status: Type.Optional(
      Type.Union([
        Type.Literal('AVAILABLE'),
        Type.Literal('BUSY'),
        Type.Literal('OFFLINE'),
        Type.Literal('DISABLED'),
      ]),
    ),
  },
  { additionalProperties: false },
);

export const LocalHeartbeatResponseSchema = Type.Object(
  {
    computeTarget: ComputeTargetSummarySchema,
  },
  { additionalProperties: false },
);

export type GpuDevice = Static<typeof GpuDeviceSchema>;
export type HardwareCapabilities = Static<typeof HardwareCapabilitiesSchema>;
export type EngineCapability = Static<typeof EngineCapabilitySchema>;
export type ComputeTargetSummary = Static<typeof ComputeTargetSummarySchema>;
export type SystemCapabilitiesResponse = Static<typeof SystemCapabilitiesResponseSchema>;
export type LocalHeartbeatRequest = Static<typeof LocalHeartbeatRequestSchema>;
export type LocalHeartbeatResponse = Static<typeof LocalHeartbeatResponseSchema>;
