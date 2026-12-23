import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { formatBelgianDate, formatEurFromCents } from "@/lib/format/be";
import { listOutgoingInvoices } from "@/lib/invoices/queries";

export default async function OutgoingPage() {
  const invoices = await listOutgoingInvoices();
  const totalCents = invoices?.reduce((sum, invoice) => sum + (invoice.totalCents ?? 0), 0) ?? 0;

  return (
    <>
      <PageHeader title="Uitgaande facturen" description="Beheer de facturen die je naar klanten verstuurt." action="Nieuwe factuur" href="/invoices/new" />
      <div className="mini-summary">
        <div>
          <small>Uitgaande facturen</small>
          <b>{invoices?.length ?? "—"}</b>
        </div>
        <div>
          <small>Berekend totaal</small>
          <b>{invoices ? formatEurFromCents(totalCents) : "—"}</b>
        </div>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Alle uitgaande facturen</h2>
            <p>Concepten hebben nog geen factuurnummer. Bedragen komen uit de factuurregels.</p>
          </div>
        </div>
        {invoices === null ? (
          <p className="form-alert">De uitgaande facturen konden niet worden geladen.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Factuur</th>
                  <th>Klant</th>
                  <th>Factuurdatum</th>
                  <th>Vervaldatum</th>
                  <th>Bedrag</th>
                  <th>Status</th>
                  <th>Actie</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <b>{invoice.numberLabel}</b>
                    </td>
                    <td>{invoice.customerName}</td>
                    <td>{formatBelgianDate(invoice.issueDate)}</td>
                    <td>{invoice.dueDate ? formatBelgianDate(invoice.dueDate) : "—"}</td>
                    <td className="amount">{invoice.totalCents === null ? "—" : formatEurFromCents(invoice.totalCents)}</td>
                    <td>{invoice.statusLabel}</td>
                    <td>
                      {invoice.canEdit ? (
                        <Link href={`/invoices/${invoice.id}/edit`} className="text-link">
                          Bewerken
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty-cell">
                      Geen uitgaande facturen gevonden.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
