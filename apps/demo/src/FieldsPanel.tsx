import { fieldsOf, type GraphicsDocument, type TemplateField } from "@jsilvanus/graphics-editor";

/** One input per fill-in field of the document. Values are kept by the parent and sent with an export. */
export function FieldsPanel({
  document,
  values,
  onChange,
}: {
  document: GraphicsDocument;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  const fields: TemplateField[] = fieldsOf(document);
  if (fields.length === 0) {
    return (
      <p className="fields-panel-empty">
        This document has no fill-in fields. Load the fill-in sample to try one.
      </p>
    );
  }
  const set = (key: string, value: string) => onChange({ ...values, [key]: value });
  return (
    <fieldset className="fields-panel" aria-label="Fill-in fields">
      <legend>Fill-in fields</legend>
      {fields.map(field => {
        const id = `field-${field.key.replace(/\W+/g, "-")}`;
        const common = {
          id,
          value: values[field.key] ?? "",
          placeholder: field.placeholder ?? field.label,
          required: field.required,
          onChange: (event: { target: { value: string } }) => set(field.key, event.target.value),
        };
        return (
          <label key={field.key} htmlFor={id}>
            <span>
              {field.label}
              {field.required ? " *" : ""}
            </span>
            {field.kind === "multiline" ? (
              <textarea {...common} rows={3} />
            ) : (
              <input type="text" {...common} />
            )}
          </label>
        );
      })}
    </fieldset>
  );
}
