export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit

export interface SafeJsonImportResult<T> {
  ok: boolean;
  data?: T;
  errors: string[];
}

export async function readAndValidateJsonFile<T>(
  file: File,
  validator: (parsed: unknown) => string[],
  maxBytes = MAX_IMPORT_FILE_BYTES
): Promise<SafeJsonImportResult<T>> {
  if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
    return { ok: false, errors: ['Only .json files are supported for import.'] };
  }
  if (file.size === 0) {
    return { ok: false, errors: ['Selected JSON file is empty.'] };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      errors: [`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`],
    };
  }

  let parsed: unknown;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      errors: [`Malformed JSON: ${err instanceof Error ? err.message : 'parse error'}`],
    };
  }

  const errors = validator(parsed);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, data: parsed as T, errors: [] };
}

export function parseAndValidateJsonString<T>(
  rawText: string,
  validator: (parsed: unknown) => string[]
): SafeJsonImportResult<T> {
  if (!rawText || !rawText.trim()) {
    return { ok: false, errors: ['JSON input is empty.'] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Malformed JSON: ${err instanceof Error ? err.message : 'parse error'}`],
    };
  }
  const errors = validator(parsed);
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, data: parsed as T, errors: [] };
}
