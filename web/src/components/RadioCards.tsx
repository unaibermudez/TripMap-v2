import { useId } from 'react';
import type { ChoiceOption } from '@/lib/tripList';

interface RadioCardsProps<T extends string> {
  legend: string;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** Grupo de radios con tarjetas: `fieldset` con `legend`; el nombre de cada radio es su etiqueta y la explicación va aparte. */
export function RadioCards<T extends string>({ legend, options, value, onChange }: RadioCardsProps<T>) {
  const name = useId();
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm text-secondary-strong">{legend}</legend>
      {options.map((option) => {
        const labelId = `${name}-${option.value}-label`;
        return (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-sm border border-line px-3.5 py-3 hover:bg-raised-2 has-[:checked]:border-accent has-[:checked]:bg-raised has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              aria-labelledby={labelId}
              aria-describedby={`${labelId}-hint`}
              className="mt-1 size-4 shrink-0 accent-accent"
            />
            <span className="min-w-0">
              <span id={labelId} className="block text-sm font-medium text-ui">
                {option.label}
              </span>
              <span id={`${labelId}-hint`} className="block text-[13px] text-muted">
                {option.description}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
