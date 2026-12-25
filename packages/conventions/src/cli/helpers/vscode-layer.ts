type JsonRecord = Record<string, JsonValue>;
type JsonValue = boolean | JsonValue[] | null | number | string | { [key: string]: JsonValue };

/**
 * A JSON object as opposed to an array or a scalar: the shape both editor-settings layers are written in.
 * @param value Value to inspect.
 */
function isRecord(value: JsonValue): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A list of plain strings — the shape the settings files use for language ids and extension ids, where the
 * host's entries grow the shared ones instead of replacing them.
 * @param value Value to inspect.
 */
function isStringList(value: JsonValue): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Joins the layer the package ships with the host's own file. Values and nested objects come from the shared
 * layer, since a host repeating them would only fork the copy; string lists are unioned, so the host adds the
 * languages and extensions its stack needs. Anything the shared layer does not name is left exactly as the host
 * wrote it, which is where a repository keeps its framework-specific settings.
 * @param shared Parsed layer the package ships.
 * @param local Parsed file the host keeps, empty when it has none yet.
 */
function mergeLayers(shared: JsonRecord, local: JsonRecord): JsonRecord {
  const merged: JsonRecord = { ...local };

  for (const [key, sharedValue] of Object.entries(shared)) {
    const localValue = local[key];

    if (isStringList(sharedValue) && localValue !== undefined && isStringList(localValue)) {
      merged[key] = [...new Set([...sharedValue, ...localValue])];
      continue;
    }

    if (isRecord(sharedValue) && localValue !== undefined && isRecord(localValue)) {
      merged[key] = mergeLayers(sharedValue, localValue);
      continue;
    }

    merged[key] = sharedValue;
  }

  return merged;
}

/**
 * Serializes a settings file: keys in the order Biome's assist asks for, one value per line. The layout stops
 * short of what a repository's formatter wants, because Biome folds a short list back into the line of its key
 * — so a caller writing into a host hands the file to that host's formatter afterwards, which is what
 * `setup-vscode` does. The serializer never claims the last word on layout.
 * @param value Merged settings to write.
 * @param indent Indentation the host file already uses.
 */
function renderVscodeJson(value: JsonValue, indent: number | string): string {
  return `${JSON.stringify(sortKeys(value), null, indent)}\n`;
}

/**
 * Copies the tree with every object's keys sorted, which is the order Biome's sorted-keys assist asks for.
 * Arrays keep their order: it carries meaning in `eslint.validate` and in extension recommendations.
 * @param value Value to rewrite.
 */
function sortKeys(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeys(item));
  }

  if (!isRecord(value)) {
    return value;
  }

  const sorted: JsonRecord = {};

  for (const [key, item] of Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1))) {
    sorted[key] = sortKeys(item);
  }

  return sorted;
}

export type { JsonRecord, JsonValue };
export { isRecord, mergeLayers, renderVscodeJson };
