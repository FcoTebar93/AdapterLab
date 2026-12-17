import { Type, type Static } from '@sinclair/typebox';

export const DependencyStatusSchema = Type.Union([Type.Literal('up'), Type.Literal('down')]);

export const DependencyCheckSchema = Type.Object(
  {
    status: DependencyStatusSchema,
    latencyMs: Type.Number({ minimum: 0 }),
    error: Type.Union([Type.String(), Type.Null()]),
  },
  { additionalProperties: false },
);

export const SystemHealthStatusSchema = Type.Union([
  Type.Literal('ok'),
  Type.Literal('degraded'),
  Type.Literal('error'),
]);

export const SystemHealthResponseSchema = Type.Object(
  {
    status: SystemHealthStatusSchema,
    service: Type.Literal('api'),
    checks: Type.Object(
      {
        postgres: DependencyCheckSchema,
        redis: DependencyCheckSchema,
      },
      { additionalProperties: false },
    ),
    warnings: Type.Optional(Type.Array(Type.String())),
  },
  { additionalProperties: false },
);

export type DependencyCheck = Static<typeof DependencyCheckSchema>;
export type SystemHealthResponse = Static<typeof SystemHealthResponseSchema>;

export function aggregateHealthStatus(
  checks: SystemHealthResponse['checks'],
): SystemHealthResponse['status'] {
  const values = Object.values(checks).map((check) => check.status);
  if (values.every((status) => status === 'up')) {
    return 'ok';
  }
  if (values.every((status) => status === 'down')) {
    return 'error';
  }
  return 'degraded';
}
