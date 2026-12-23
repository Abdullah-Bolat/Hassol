import Link from "next/link";
import { formatBelgianDate, formatEurFromCents } from "@/lib/format/be";
import { displayOptionalText } from "@/lib/invoices/outgoing-draft";
import type { OutgoingInvoiceDetail } from "@/lib/invoices/load-outgoing-invoice";
import type { OutgoingPartyView } from "@/lib/invoices/load-outgoing-review";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="muted">{label}</p>
      <b>{value}</b>
    </div>
  );
}

function PartyFields({ party, seller }: { party: OutgoingPartyView; seller?: boolean }) {
  const taxId = [party.vatNumber, party.enterpriseNumber].filter(Boolean).join(" / ");
  return (
    <div className="form-grid">
      <Field label={seller ? "Juridische naam" : "Klantnaam"} value={displayOptionalText(party.name)} />
      <Field label={seller ? "Btw-nummer" : "Btw- / ondernemingsnummer"} value={displayOptionalText(taxId)} />
      <Field label="Adres" value={displayOptionalText(party.addressLine1)} />
      <Field label="Postcode en gemeente" value={displayOptionalText([party.postalCode, party.city].filter(Boolean).join(" "))} />
      <Field label="Land" value={displayOptionalText(party.countryCode)} />
      {seller && <Field label="E-mail" value={displayOptionalText(party.email)} />}
    </div>
  );
}

function timestampDate(value: string | null): string {
  if (!value) return "—";
  const datePart = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? formatBelgianDate(datePart) : "—";
}

const statusLabels: Record<string, string> = {
  draft: "Concept",
  finalized: "Gefinaliseerd",
  sent: "Verzonden",
  cancelled: "Geannuleerd",
};

export function InvoiceDetail({ invoice }: { invoice: OutgoingInvoiceDetail }) {
  const historical = invoice.historical;
  const netLabel = historical
    ? invoice.persistedSubtotalCents === null
      ? "—"
      : formatEurFromCents(invoice.persistedSubtotalCents)
    : invoice.preview
      ? formatEurFromCents(invoice.preview.subtotalCents)
      : "—";
  const vatLabel = historical
    ? invoice.persistedVatTotalCents === null
      ? "—"
      : formatEurFromCents(invoice.persistedVatTotalCents)
    : invoice.preview
      ? formatEurFromCents(invoice.preview.vatTotalCents)
      : "—";
  const grossLabel = historical
    ? invoice.persistedTotalCents === null
      ? "—"
      : formatEurFromCents(invoice.persistedTotalCents)
    : invoice.preview
      ? formatEurFromCents(invoice.preview.totalCents)
      : "—";

  return (
    <>
      {invoice.documentStatus === "cancelled" && (
        <p className="form-alert" role="status">
          Deze factuur is geannuleerd.
        </p>
      )}
      {invoice.documentStatus === "draft" && (
        <div className="demo-callout">De bedragen van dit concept zijn een preview. Het factuurnummer wordt pas bij finalisatie toegekend.</div>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Status</h2>
            <p>{historical ? "Historische factuurgegevens. Deze waarden wijzigen niet meer." : "Actuele conceptgegevens."}</p>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Status" value={statusLabels[invoice.documentStatus] ?? invoice.documentStatus} />
          <Field label="Factuurnummer" value={invoice.invoiceNumber ?? (invoice.documentStatus === "cancelled" ? "Geannuleerd concept" : "Concept")} />
          <Field label="Gefinaliseerd op" value={timestampDate(invoice.finalizedAt)} />
          <Field label="Verzonden op" value={timestampDate(invoice.sentAt)} />
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Verkoper</h2>
            <p>{historical ? "Vastgelegde verkopergegevens." : "Huidige ondernemingsgegevens."}</p>
          </div>
        </div>
        <PartyFields party={invoice.seller} seller />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Koper</h2>
            <p>{historical ? "Vastgelegde klantgegevens." : "Huidige klantgegevens."}</p>
          </div>
        </div>
        <PartyFields party={invoice.buyer} />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Factuurgegevens</h2>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Factuurdatum" value={formatBelgianDate(invoice.issueDate)} />
          <Field label="Vervaldatum" value={invoice.dueDate ? formatBelgianDate(invoice.dueDate) : "—"} />
          <Field label="Betalingstermijn" value={invoice.paymentTermDays ? `${invoice.paymentTermDays} dagen` : "—"} />
          <Field label="Munteenheid" value={displayOptionalText(invoice.currency)} />
          <Field label="Betalingsinstructies" value={displayOptionalText(invoice.paymentInstructions)} />
          <Field label="Referentie koper" value={displayOptionalText(invoice.buyerReference)} />
          <Field label="Bestelbon" value={displayOptionalText(invoice.purchaseOrderReference)} />
          <Field label="Notities" value={displayOptionalText(invoice.notes)} />
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Factuurregels</h2>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Positie</th>
                <th>Omschrijving</th>
                <th>Aantal</th>
                <th>Eenheid</th>
                <th>Eenheidsprijs</th>
                <th>Btw-categorie</th>
                <th>Btw-tarief</th>
                <th>Korting</th>
                <th>Netto</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.position}>
                  <td>{line.position}</td>
                  <td>{displayOptionalText(line.description)}</td>
                  <td>{line.quantity}</td>
                  <td>{line.unitCode}</td>
                  <td>{line.unitPrice}</td>
                  <td>{line.vatCategory}</td>
                  <td>{line.vatRate}%</td>
                  <td>{line.discountRate}%</td>
                  <td className="amount">{line.lineNetCents === null ? "—" : formatEurFromCents(line.lineNetCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Totalen</h2>
            <p>{historical ? "Opgeslagen factuurtotalen." : "Preview op basis van de factuurregels."}</p>
          </div>
        </div>
        <div className="totals">
          <div>
            <span>{historical ? "Nettobedrag" : "Nettobedrag (preview)"}</span>
            <b>{netLabel}</b>
          </div>
          {(historical ? invoice.persistedVatBreakdown : invoice.preview?.vatByRate)?.map((row) => (
            <div key={row.rate} className="vat-row">
              <span>
                Btw {row.rate}% over {formatEurFromCents(row.taxableCents)}
                {historical ? "" : " (preview)"}
              </span>
              <b>{formatEurFromCents(row.vatCents)}</b>
            </div>
          ))}
          <div>
            <span>{historical ? "Totaal btw" : "Totaal btw (preview)"}</span>
            <b>{vatLabel}</b>
          </div>
          <div className="grand-total">
            <span>{historical ? "Brutototaal" : "Brutototaal (preview)"}</span>
            <strong>{grossLabel}</strong>
          </div>
        </div>
        <div className="form-actions">
          <Link href="/outgoing" className="secondary-button">
            Terug naar overzicht
          </Link>
          {invoice.canEdit && (
            <Link href={`/invoices/${invoice.invoiceId}/edit`} className="secondary-button">
              Bewerken
            </Link>
          )}
          {invoice.canReview && (
            <Link href={`/invoices/${invoice.invoiceId}/review`} className="primary-button">
              Controleren
            </Link>
          )}
        </div>
      </section>
    </>
  );
}
