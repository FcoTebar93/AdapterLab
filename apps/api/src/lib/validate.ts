import type { Static, TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

export class RequestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestValidationError';
  }
}

export function parseWithSchema<T extends TSchema>(schema: T, data: unknown): Static<T> {
  const cleaned = Value.Clean(schema, structuredClone(data)) as unknown;
  if (!Value.Check(schema, cleaned)) {
    const first = Value.Errors(schema, cleaned).First();
    const path = first?.path || '/';
    const message = first?.message || 'Invalid request';
    throw new RequestValidationError(`${path}: ${message}`);
  }
  return cleaned as Static<T>;
}
