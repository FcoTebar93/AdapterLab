import { en } from './en';
import { es } from './es';
import type { Locale, MessageTree, TranslateFn } from './types';

export type { Locale, TranslateFn } from './types';

const catalogs: Record<Locale, MessageTree> = { es, en };

const LOCALE_KEY = 'adapterlab.locale';

export function getStoredLocale(): Locale {
  const raw = window.localStorage.getItem(LOCALE_KEY);
  return raw === 'en' || raw === 'es' ? raw : 'es';
}

export function setStoredLocale(locale: Locale): void {
  window.localStorage.setItem(LOCALE_KEY, locale);
}

function lookup(tree: MessageTree, key: string): string | undefined {
  const parts = key.split('.');
  let node: string | MessageTree | undefined = tree;
  for (const part of parts) {
    if (!node || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function createTranslator(locale: Locale): TranslateFn {
  const primary = catalogs[locale];
  const fallback = catalogs.en;
  return (key, vars) => {
    let text = lookup(primary, key) ?? lookup(fallback, key) ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.replaceAll(`{${name}}`, String(value));
      }
    }
    return text;
  };
}
