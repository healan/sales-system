import React from 'react';
import { AddRounded, RemoveRounded } from '@mui/icons-material';

// Whole-number input with − / + buttons. value is a string; '' means nothing entered.
export default function Stepper({ value, onChange, min = 0, max, label, invalid, describedBy }) {
  const current = Number(value) || 0;
  return (
    <div className="b-stepper">
      <button type="button" onClick={() => onChange(String(Math.min(current - 1, max)))} disabled={current <= min} aria-label={`${label} 1개 빼기`}><RemoveRounded fontSize="small" /></button>
      <input
        type="text" inputMode="numeric" value={value} placeholder="0" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          if (/^\d{0,6}$/.test(event.target.value)) onChange(event.target.value.replace(/^0+(?=\d)/, ''));
        }}
      />
      <button type="button" onClick={() => onChange(String(current + 1))} disabled={current >= max} aria-label={`${label} 1개 더하기`}><AddRounded fontSize="small" /></button>
    </div>
  );
}
