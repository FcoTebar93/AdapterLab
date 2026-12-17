import { Type, type Static } from '@sinclair/typebox';
import { QuantizationModeSchema } from './training.js';

export const QloraCapabilityCodeSchema = Type.Union([
  Type.Literal('OK'),
  Type.Literal('MODEL_UNSUPPORTED'),
  Type.Literal('CUDA_REQUIRED'),
  Type.Literal('OS_UNSUPPORTED'),
  Type.Literal('NO_HARDWARE_PROBE'),
  Type.Literal('BNB_UNAVAILABLE'),
]);

export const QloraCapabilityResponseSchema = Type.Object(
  {
    quantizationMode: QuantizationModeSchema,
    available: Type.Boolean(),
    code: QloraCapabilityCodeSchema,
    message: Type.String(),
    recommendedComputeDtype: Type.Union([
      Type.Literal('bfloat16'),
      Type.Literal('float16'),
      Type.Null(),
    ]),
    doubleQuant: Type.Boolean(),
    modelId: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const QloraCapabilityQuerySchema = Type.Object(
  {
    modelId: Type.String({ minLength: 1 }),
    quantizationMode: Type.Optional(QuantizationModeSchema),
  },
  { additionalProperties: false },
);

export type QloraCapabilityCode = Static<typeof QloraCapabilityCodeSchema>;
export type QloraCapabilityResponse = Static<typeof QloraCapabilityResponseSchema>;
export type QloraCapabilityQuery = Static<typeof QloraCapabilityQuerySchema>;
