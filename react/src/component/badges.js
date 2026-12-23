import React from 'react';
import { ErrorOutlineRounded, UndoRounded, WarningAmberRounded } from '@mui/icons-material';
import { number } from '../format.js';

export const LOW_STOCK = 5;

export function StockBadge({ count }) {
  if (Number(count) <= 0) return <span className="b-badge danger"><ErrorOutlineRounded />품절</span>;
  if (Number(count) <= LOW_STOCK) return <span className="b-badge check"><WarningAmberRounded />{number(count)}개 남음</span>;
  return <span className="b-badge ok">재고 {number(count)}개</span>;
}

export function SaleBadge({ row }) {
  if (row.canceled_at) return <span className="b-badge off">{row.return_of ? '반품 취소됨' : '취소됨'}</span>;
  if (row.return_of) return <span className="b-badge check"><UndoRounded />{row.restocked ? '반품' : '파손 반품'}</span>;
  if (row.returned_cnt > 0) return <span className="b-badge check"><UndoRounded />{row.returned_cnt >= row.sale_cnt ? '전체 반품' : `${number(row.returned_cnt)}개 반품`}</span>;
  return <span className="b-badge ok">판매</span>;
}
