import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('project selection persistence', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('stores and clears the selected project id', async () => {
    const { getSelectedProjectId, setSelectedProjectId } = await import('./projects');
    expect(getSelectedProjectId()).toBeNull();
    setSelectedProjectId('proj-1');
    expect(getSelectedProjectId()).toBe('proj-1');
    setSelectedProjectId(null);
    expect(getSelectedProjectId()).toBeNull();
  });
});
