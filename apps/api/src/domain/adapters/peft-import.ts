const ALLOWED_FILE_NAMES = new Set([
  'adapter_config.json',
  'adapter_model.safetensors',
  'adapter_model.bin',
  'adapterlab_manifest.json',
  'adapterlab_export.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'tokenizer.model',
  'vocab.json',
  'merges.txt',
  'added_tokens.json',
  'chat_template.jinja',
  'README.md',
]);

const WEIGHT_FILES = ['adapter_model.safetensors', 'adapter_model.bin'] as const;

export type PeftAdapterConfig = {
  peft_type?: unknown;
  task_type?: unknown;
  base_model_name_or_path?: unknown;
  r?: unknown;
  lora_alpha?: unknown;
  lora_dropout?: unknown;
  target_modules?: unknown;
  bias?: unknown;
  modules_to_save?: unknown;
};

export type ValidatedPeftImport = {
  adapterConfig: Record<string, unknown>;
  files: Array<{ relativePath: string; data: Buffer }>;
};

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('adapter_config.json must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function normalizeModelId(value: string): string {
  return value.trim().replaceAll('\\', '/').toLowerCase();
}

export function validatePeftImportFiles(
  files: Array<{ relativePath: string; data: Buffer }>,
  expectedBaseModelId: string,
): ValidatedPeftImport {
  if (files.length === 0) {
    throw new Error('Adapter archive is empty');
  }

  const byPath = new Map(files.map((file) => [file.relativePath.replaceAll('\\', '/'), file]));
  for (const path of byPath.keys()) {
    const base = path.split('/').pop() ?? path;
    if (path.includes('/')) {
      throw new Error(`Nested adapter paths are not supported: ${path}`);
    }
    if (!ALLOWED_FILE_NAMES.has(base)) {
      throw new Error(`Unexpected adapter file: ${path}`);
    }
    if (base === 'pytorch_model.bin' || base === 'model.safetensors') {
      throw new Error('Full base-model weights are not accepted in a PEFT adapter import');
    }
  }

  const configFile = byPath.get('adapter_config.json');
  if (!configFile) {
    throw new Error('adapter_config.json is required');
  }
  if (!WEIGHT_FILES.some((name) => byPath.has(name))) {
    throw new Error('adapter_model.safetensors or adapter_model.bin is required');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(configFile.data.toString('utf8')) as unknown;
  } catch {
    throw new Error('adapter_config.json is not valid JSON');
  }
  const adapterConfig = asRecord(parsed);
  const peftType = String(adapterConfig.peft_type ?? '').toUpperCase();
  if (peftType !== 'LORA') {
    throw new Error(`Only LoRA adapters can be imported (peft_type=${String(adapterConfig.peft_type ?? 'missing')})`);
  }
  const taskType = adapterConfig.task_type == null ? 'CAUSAL_LM' : String(adapterConfig.task_type);
  if (taskType !== 'CAUSAL_LM') {
    throw new Error(`Only CAUSAL_LM adapters can be imported (task_type=${taskType})`);
  }
  const rank = Number(adapterConfig.r);
  if (!Number.isInteger(rank) || rank < 1 || rank > 256) {
    throw new Error('adapter_config.json r must be an integer between 1 and 256');
  }
  const alpha = Number(adapterConfig.lora_alpha);
  if (!Number.isFinite(alpha) || alpha < 1) {
    throw new Error('adapter_config.json lora_alpha must be a number >= 1');
  }

  const declaredBase = adapterConfig.base_model_name_or_path;
  if (typeof declaredBase === 'string' && declaredBase.trim()) {
    const declared = normalizeModelId(declaredBase);
    const expected = normalizeModelId(expectedBaseModelId);
    const matches = declared === expected || declared.endsWith(`/${expected}`);
    if (!matches) {
      throw new Error(
        `Adapter base_model_name_or_path (${declaredBase}) does not match the selected model (${expectedBaseModelId})`,
      );
    }
  }

  return {
    adapterConfig,
    files: [...byPath.values()].map((file) => ({
      relativePath: file.relativePath.replaceAll('\\', '/'),
      data: file.data,
    })),
  };
}
