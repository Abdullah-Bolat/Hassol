"use client";

import { useState } from "react";
import { archiveCustomer } from "@/lib/customers/actions";

export function ArchiveCustomerButton({ customerId, customerName }: { customerId: string; customerName: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="secondary-button danger" onClick={() => setOpen(true)}>
        Klant archiveren
      </button>
      {open && (
        <div className="dialog-backdrop">
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="archive-title">
            <h2 id="archive-title">Klant archiveren?</h2>
            <p>
              <b>{customerName}</b> verdwijnt uit de actieve lijst. Gekoppelde facturen blijven bewaard.
            </p>
            <form action={archiveCustomer} className="form-actions">
              <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
                Annuleren
              </button>
              <input type="hidden" name="customerId" value={customerId} />
              <button type="submit" className="primary-button danger">
                Archiveren
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
