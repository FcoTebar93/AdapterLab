import { describe, expect, it } from 'vitest';
import {
  EvaluationValidationError,
  assertBaseRevisionCompatible,
} from '../src/application/evaluations/evaluation-use-cases.js';

describe('evaluation base revision gate', () => {
  it('allows matching revisions without compatibility mode', () => {
    expect(() =>
      assertBaseRevisionCompatible('abc123', 'abc123', false),
    ).not.toThrow();
  });

  it('rejects mismatched revisions unless compatibility mode is on', () => {
    expect(() => assertBaseRevisionCompatible('trained', 'catalogue', false)).toThrow(
      EvaluationValidationError,
    );
    expect(() => assertBaseRevisionCompatible('trained', 'catalogue', true)).not.toThrow();
  });
});
