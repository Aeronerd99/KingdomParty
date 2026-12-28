import { Button } from '@kingdom-party/ui';
import { useId, useState } from 'react';
import { defaultsFor, fieldsOf, type Field, type Values } from './schema.ts';

/** A form for any game's settings, made from its config schema. */
export function SetupForm({
  schema,
  last,
  onStart,
}: {
  schema: unknown;
  /** What the game was last started with, if ever. */
  last?: unknown;
  onStart: (config: Values) => void;
}) {
  const fields = fieldsOf(schema);
  const [values, setValues] = useState(() => defaultsFor(fields, last));
  // The number boxes read their value only when first drawn.
  const [resets, setResets] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        onStart(values);
      }}
    >
      <Fields key={resets} fields={fields} values={values} onChange={setValues} />
      <Button type="submit" look="main">
        Start
      </Button>
      {fields.length > 0 && (
        <Button
          onClick={() => {
            setValues(defaultsFor(fields));
            setResets(resets + 1);
          }}
        >
          Use the defaults
        </Button>
      )}
    </form>
  );
}

interface FieldsProps {
  fields: Field[];
  values: Values;
  onChange: (values: Values) => void;
}
function Fields({ fields, values, onChange }: FieldsProps) {
  return fields.map((field) => (
    <FieldInput
      key={field.name}
      field={field}
      value={values[field.name]}
      onChange={(value) => {
        const next = { ...values, [field.name]: value };
        // Left out, so that the game's own default applies.
        if (value === undefined) delete next[field.name];
        onChange(next);
      }}
    />
  ));
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const id = useId();
  const hint = field.hint && <small id={`${id}-hint`}>{field.hint}</small>;
  const described = field.hint ? { 'aria-describedby': `${id}-hint` } : {};

  switch (field.kind) {
    case 'group':
      return (
        <fieldset className="stack">
          <legend>{field.label}</legend>
          {hint}
          <Fields fields={field.fields} values={(value ?? {}) as Values} onChange={onChange} />
        </fieldset>
      );
    case 'switch':
      return (
        <div>
          <label className="check">
            <input
              type="checkbox"
              checked={value === true}
              onChange={(event) => onChange(event.target.checked)}
              {...described}
            />
            {field.label}
          </label>
          {hint}
        </div>
      );
    case 'choice':
      return (
        <div className="field">
          <label htmlFor={id}>{field.label}</label>
          <select
            id={id}
            value={field.options.indexOf(value as string)}
            onChange={(event) => onChange(field.options[Number(event.target.value)])}
            {...described}
          >
            {field.default === undefined && <option value={-1}>Game’s default</option>}
            {field.options.map((option, index) => (
              <option key={index} value={index}>
                {String(option)}
              </option>
            ))}
          </select>
          {hint}
        </div>
      );
    case 'number':
      return (
        <div className="field">
          <label htmlFor={id}>{field.label}</label>
          <input
            id={id}
            type="number"
            required={field.default !== undefined}
            min={field.min}
            max={field.max}
            step={field.whole ? 1 : 'any'}
            defaultValue={value as number | undefined}
            onChange={({ target }) =>
              onChange(Number.isNaN(target.valueAsNumber) ? undefined : target.valueAsNumber)
            }
            {...described}
          />
          {hint}
        </div>
      );
    case 'text':
      return (
        <div className="field">
          <label htmlFor={id}>{field.label}</label>
          <input
            id={id}
            value={(value as string | undefined) ?? ''}
            maxLength={field.maxLength}
            onChange={(event) => onChange(event.target.value)}
            {...described}
          />
          {hint}
        </div>
      );
    case 'fixed':
      return (
        <p>
          {field.label}: cannot be changed here, so the game’s default is used. {hint}
        </p>
      );
  }
}
