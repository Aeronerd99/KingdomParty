/** The parts of JSON Schema that a Zod config can produce and a form can show. */
interface Schema {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: (string | number)[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  properties?: Record<string, Schema>;
}

interface Base {
  name: string;
  label: string;
  hint: string | undefined;
  default: unknown;
}
export type Field = Base &
  (
    | { kind: 'number'; whole: boolean; min: number | undefined; max: number | undefined }
    | { kind: 'switch' | 'fixed' }
    | { kind: 'choice'; options: (string | number)[] }
    | { kind: 'text'; maxLength: number | undefined }
    | { kind: 'group'; fields: Field[] }
  );
export type Values = Record<string, unknown>;

export function fieldsOf(schema: unknown): Field[] {
  const { properties = {} } = schema as Schema;
  return Object.entries(properties).map(([name, property]) => ({
    name,
    label: property.title ?? toLabel(name),
    hint: property.description,
    default: property.default,
    ...kindOf(property),
  })) as Field[];
}

/** What the form starts with. Fields without a default are left out. */
export function defaultsFor(fields: Field[], given: unknown = {}): Values {
  const over = (given ?? {}) as Values;
  const values: Values = {};
  for (const field of fields) {
    const value =
      field.kind === 'group'
        ? defaultsFor(field.fields, over[field.name] ?? field.default)
        : (over[field.name] ?? field.default ?? (field.kind === 'switch' ? false : undefined));
    if (field.kind !== 'fixed' && value !== undefined) values[field.name] = value;
  }
  return values;
}

function kindOf(schema: Schema): object {
  if (schema.enum) return { kind: 'choice', options: schema.enum };
  switch (schema.type) {
    case 'integer':
    case 'number':
      return {
        kind: 'number',
        whole: schema.type === 'integer',
        // Zod writes the largest safe number where a game set no limit.
        min: meaningful(schema.minimum),
        max: meaningful(schema.maximum),
      };
    case 'boolean':
      return { kind: 'switch' };
    case 'string':
      return { kind: 'text', maxLength: schema.maxLength };
    case 'object':
      return schema.properties ? { kind: 'group', fields: fieldsOf(schema) } : { kind: 'fixed' };
    default:
      return { kind: 'fixed' };
  }
}

const meaningful = (limit: number | undefined) =>
  limit !== undefined && Math.abs(limit) < Number.MAX_SAFE_INTEGER ? limit : undefined;

/** "pickSeconds" becomes "Pick seconds". */
function toLabel(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
