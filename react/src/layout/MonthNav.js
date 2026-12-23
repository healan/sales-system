import React from 'react';
import { ArrowBackRounded, ArrowForwardRounded } from '@mui/icons-material';
import { addMonths, monthKey, monthText } from '../format.js';

export default function MonthNav({ month, onChange }) {
  return (
    <div className="b-month" role="group" aria-label="월 선택">
      <button type="button" className="b-btn round" onClick={() => onChange(addMonths(month, -1))} aria-label="이전 달"><ArrowBackRounded fontSize="small" /></button>
      <span aria-live="polite">{monthText(month)}</span>
      <button type="button" className="b-btn round" onClick={() => onChange(addMonths(month, 1))} disabled={month >= monthKey(new Date())} aria-label="다음 달"><ArrowForwardRounded fontSize="small" /></button>
    </div>
  );
}
