"use client";

import { type ReactNode, useEffect, useRef } from "react";

export function MovementDetailDialog({ title, children, onClose }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="panel movement-detail-dialog" aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="panel-heading"><h2>{title}</h2>
        <button type="button" className="refresh" onClick={onClose}>Cerrar detalle</button>
      </header>
      {children}
    </dialog>
  );
}

export function DetailEye() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.5" />
  </svg>;
}
