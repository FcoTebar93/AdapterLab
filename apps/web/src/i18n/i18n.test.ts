import { describe, expect, it } from 'vitest';
import { createTranslator } from './index';

describe('i18n', () => {
  it('translates Spanish keys with interpolation', () => {
    const t = createTranslator('es');
    expect(t('projects.title')).toBe('Proyectos');
    expect(t('common.total', { count: 3 })).toBe('3 en total');
    expect(t('nav.prepare')).toBe('Preparar');
  });

  it('falls back to English for missing Spanish keys and unknown keys', () => {
    const t = createTranslator('es');
    expect(t('brand')).toBe('AdapterLab');
    expect(t('does.not.exist')).toBe('does.not.exist');
  });

  it('uses English catalog', () => {
    const t = createTranslator('en');
    expect(t('home.ctaCreate')).toBe('Create project');
    expect(t('training.launch')).toBe('Launch training');
  });
});
