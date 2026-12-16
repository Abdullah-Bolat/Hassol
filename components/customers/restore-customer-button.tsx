"use client";

import { useState } from "react";
import { restoreCustomer } from "@/lib/customers/actions";

export function RestoreCustomerButton({ customerId, customerName }: { customerId: string; customerName: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
        Klant herstellen
      </button>
      {open && (
        <div className="dialog-backdrop">
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="restore-title">
            <h2 id="restore-title">Klant herstellen?</h2>
            <p>
              <b>{customerName}</b> komt terug in de actieve lijst. Bestaande facturen blijven gekoppeld.
            </p>
            <form action={restoreCustomer} className="form-actions">
              <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
                Annuleren
              </button>
              <input type="hidden" name="customerId" value={customerId} />
              <button type="submit" className="primary-button">
                Herstellen
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
