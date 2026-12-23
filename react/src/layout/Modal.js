import React, { useEffect, useRef } from 'react';

export default function Modal({ title, busy, onClose, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const element = ref.current;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={ref} className="b-dialog" aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id="dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}
