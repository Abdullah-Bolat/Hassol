import Link from "next/link";
import { FinalizeInvoiceButton } from "@/components/invoices/finalize-invoice-button";
import { formatBelgianDate, formatEurFromCents } from "@/lib/format/be";
import { displayOptionalText } from "@/lib/invoices/outgoing-draft";
import type { OutgoingPartyView, OutgoingReview } from "@/lib/invoices/load-outgoing-review";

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

export function InvoiceReview({ review }: { review: OutgoingReview }) {
  const previewGross = review.preview ? formatEurFromCents(review.preview.totalCents) : "—";

  return (
    <>
      <div className="demo-callout">
        De bedragen op deze pagina zijn een preview. Het factuurnummer wordt pas bij finalisatie toegekend.
      </div>
      {review.blockers.map((blocker) => (
        <p key={blocker} className="form-alert" role="alert">
          {blocker}
        </p>
      ))}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Verkoper</h2>
            <p>Ondernemingsgegevens die bij finalisatie worden vastgelegd.</p>
          </div>
        </div>
        <PartyFields party={review.seller} seller />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Koper</h2>
            <p>Klantgegevens die bij finalisatie worden vastgelegd.</p>
          </div>
        </div>
        <PartyFields party={review.buyer} />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Factuurgegevens</h2>
            <p>Controleer de datums en optionele referenties.</p>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Factuurdatum" value={formatBelgianDate(review.issueDate)} />
          <Field label="Vervaldatum" value={review.dueDate ? formatBelgianDate(review.dueDate) : "—"} />
          <Field label="Betalingstermijn" value={review.paymentTermDays ? `${review.paymentTermDays} dagen` : "—"} />
          <Field label="Munteenheid" value={displayOptionalText(review.currency)} />
          <Field label="Betalingsinstructies" value={displayOptionalText(review.paymentInstructions)} />
          <Field label="Referentie koper" value={displayOptionalText(review.buyerReference)} />
          <Field label="Bestelbon" value={displayOptionalText(review.purchaseOrderReference)} />
          <Field label="Notities" value={displayOptionalText(review.notes)} />
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Factuurregels</h2>
            <p>Preview van de regels zoals ze nu in het concept staan.</p>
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
              {review.lines.map((line) => (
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
            <p>Preview op basis van de huidige factuurregels.</p>
          </div>
        </div>
        {review.preview ? (
          <div className="totals">
            <div>
              <span>Nettobedrag (preview)</span>
              <b>{formatEurFromCents(review.preview.subtotalCents)}</b>
            </div>
            {review.preview.vatByRate.map((row) => (
              <div key={row.rate} className="vat-row">
                <span>
                  Btw {row.rate}% over {formatEurFromCents(row.taxableCents)} (preview)
                </span>
                <b>{formatEurFromCents(row.vatCents)}</b>
              </div>
            ))}
            <div>
              <span>Totaal btw (preview)</span>
              <b>{formatEurFromCents(review.preview.vatTotalCents)}</b>
            </div>
            <div className="grand-total">
              <span>Brutototaal (preview)</span>
              <strong>{formatEurFromCents(review.preview.totalCents)}</strong>
            </div>
          </div>
        ) : (
          <p className="form-alert">De previewtotalen konden niet worden berekend.</p>
        )}
        <div className="form-actions">
          <Link href={`/invoices/${review.invoiceId}/edit`} className="secondary-button">
            Terug naar bewerken
          </Link>
          <FinalizeInvoiceButton
            invoiceId={review.invoiceId}
            reviewedUpdatedAt={review.updatedAt}
            reviewedCustomerUpdatedAt={review.customerUpdatedAt}
            reviewedCompanyUpdatedAt={review.companyUpdatedAt}
            customerName={displayOptionalText(review.buyer.name)}
            amountLabel={previewGross}
            disabled={!review.canFinalize}
          />
        </div>
      </section>
    </>
  );
}
