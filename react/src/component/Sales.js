import React from 'react';
import { Link } from 'react-router-dom';
import { longDate, number, won } from '../format.js';
import QuantityEntry from './QuantityEntry.js';

export default function Sales() {
  return (
    <QuantityEntry
      title="판매 입력"
      subtitle={`${longDate(new Date())} 판매로 저장돼요`}
      loadPath="srchQuantity"
      savePath="updateQuantity"
      saveField="cur_sale_cnt"
      priceField="sale_price"
      limitToStock
      quantityLabel="판매 수량"
      cartTitle="저장할 판매"
      cartEmpty="판매한 상품의 수량을 입력하면 여기에 모여요."
      saveLabel="판매 저장"
      renderTotal={(units, amount) => <><p className="b-muted">모두 {number(units)}개</p><p className="b-num xl">{won(amount)}</p></>}
      savedMessage={(units, amount) => `${number(units)}개, ${won(amount)}어치 판매를 저장했어요. 재고도 함께 줄었어요.`}
      savedLink={<Link to="/sales/history">판매 내역 보기</Link>}
    />
  );
}
