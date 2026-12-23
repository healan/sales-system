import React from 'react';
import { Link } from 'react-router-dom';
import { number, won } from '../format.js';
import QuantityEntry from './QuantityEntry.js';

const lowestFirst = (a, b) => a.invt_cnt - b.invt_cnt;

export default function Inventory() {
  return (
    <QuantityEntry
      title="재고"
      headerLink={<Link className="b-btn" to="/inventory/count">재고 맞추기</Link>}
      subtitle="들어온 수량을 입력하면 재고에 더해져요"
      loadPath="srchInventory"
      savePath="updateInventory"
      saveField="cur_invt_cnt"
      priceField="pur_price"
      sortRows={lowestFirst}
      quantityLabel="입고 수량"
      cartTitle="저장할 입고"
      cartEmpty="들어온 상품의 수량을 입력하면 여기에 모여요."
      saveLabel="입고 저장"
      renderTotal={(units, amount) => <><p className="b-muted">매입가로 {won(amount)}</p><p className="b-num xl">{number(units)}개</p></>}
      savedMessage={(units) => `${number(units)}개 입고를 저장했어요. 재고가 늘었어요.`}
    />
  );
}
