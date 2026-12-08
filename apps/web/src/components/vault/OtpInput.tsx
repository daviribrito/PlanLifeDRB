import type { Ref } from 'react';

/** Campo de código TOTP com 6 caixas visuais (um input real por baixo). */
export function OtpInput({
  value,
  onChange,
  inputRef,
  readOnly,
  invalid,
  describedBy,
}: {
  value: string;
  onChange: (v: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  readOnly?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="otp">
      <input
        ref={inputRef}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        readOnly={readOnly}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-label="Código de 6 dígitos"
      />
      <div className="otp-boxes" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={`${value[i] ? 'filled' : ''}${i === value.length ? ' caret' : ''}`}>
            {value[i] ?? ''}
          </span>
        ))}
      </div>
    </div>
  );
}
