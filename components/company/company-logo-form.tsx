"use client";

import { useActionState, useState } from "react";
import { uploadCompanyLogo } from "@/lib/company/settings-actions";
import { type CompanySettingsState } from "@/lib/company/settings";

const initialState: CompanySettingsState = {};

export function CompanyLogoForm({ logoUrl, canEdit }: { logoUrl: string | null; canEdit: boolean }) {
  const [state, formAction, pending] = useActionState(uploadCompanyLogo, initialState);
  const [preview, setPreview] = useState<string | null>(logoUrl);

  return (
    <form action={formAction} className="customer-form">
      <h2>Logo</h2>
      {state.formError && (
        <p className="form-alert" role="alert">
          {state.formError}
        </p>
      )}
      <div className="company-logo-row">
        {preview ? <img src={preview} alt="Logo van je onderneming" className="company-logo" /> : <span className="company-logo company-logo-empty">Geen logo</span>}
        {canEdit ? (
          <label>
            Bestand
            <input
              name="logo"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setPreview(URL.createObjectURL(file));
              }}
            />
            <span className="muted">PNG, JPEG of WebP, maximaal 2 MB. Een nieuw bestand vervangt het huidige logo.</span>
          </label>
        ) : (
          <p className="muted">Alleen een eigenaar of beheerder kan het logo wijzigen.</p>
        )}
      </div>
      {canEdit && (
        <div className="form-actions">
          <button className="secondary-button" type="submit" disabled={pending}>
            {pending ? "Logo wordt opgeslagen…" : "Logo opslaan"}
          </button>
        </div>
      )}
    </form>
  );
}
