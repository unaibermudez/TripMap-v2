import { useId, type InputHTMLAttributes } from 'react';
import { inputClass } from '@/components/SiteHeader';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
}

export function Field({ label, error, ...input }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-secondary-strong">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : errorId}
        {...input}
      />
      <p id={errorId} aria-live="polite" className="min-h-0 text-sm text-red-300">
        {error}
      </p>
    </div>
  );
}

/** Error general de un formulario: `role="alert"` lo anuncia al aparecer. */
export function FormError({ message }: { message: string | null }) {
  return message === null ? null : (
    <p role="alert" className="text-sm text-red-300">
      {message}
    </p>
  );
}
