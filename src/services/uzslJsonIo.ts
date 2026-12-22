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

  try {
    return parseAndValidateJsonString(await file.text(), validator);
  } catch {
    return { ok: false, errors: ['Could not read JSON file.'] };
  }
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
  } catch {
    // JSON.parse errors can include fragments of sensitive input.
    return { ok: false, errors: ['Malformed JSON.'] };
  }
  try {
    const errors = validator(parsed);
    if (errors.length > 0) return { ok: false, errors };
    return { ok: true, data: parsed as T, errors: [] };
  } catch {
    return { ok: false, errors: ['Invalid JSON structure.'] };
  }
}
