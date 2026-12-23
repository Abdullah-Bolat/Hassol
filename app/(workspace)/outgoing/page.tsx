import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { CancelDraftButton } from "@/components/invoices/cancel-draft-button";
import { formatBelgianDate, formatEurFromCents } from "@/lib/format/be";
import {
  filterOutgoingInvoices,
  hasOutgoingListFilters,
  invalidOutgoingDateRange,
  outgoingListHref,
  outgoingStatusFilters,
  parseOutgoingListFilters,
  summarizeOutgoingInvoices,
} from "@/lib/invoices/outgoing-list";
import { listOutgoingInvoices } from "@/lib/invoices/queries";

const notices: Record<string, string> = {
  geannuleerd: "Het concept is geannuleerd.",
};

export default async function OutgoingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; notice?: string }>;
}) {
  const params = await searchParams;
  const filters = parseOutgoingListFilters(params);
  const invoices = await listOutgoingInvoices();
  const visible = invoices ? filterOutgoingInvoices(invoices, filters) : [];
  const summary = summarizeOutgoingInvoices(visible);
  const notice = params.notice ? notices[params.notice] : undefined;
  const dateRangeInvalid = invalidOutgoingDateRange(filters);
  const filtered = hasOutgoingListFilters(filters);

  return (
    <>
      <PageHeader title="Uitgaande facturen" description="Beheer de facturen die je naar klanten verstuurt." action="Nieuwe factuur" href="/invoices/new" />
      {notice && <p className="form-notice customer-banner">{notice}</p>}
      <div className="mini-summary">
        <div>
          <small>Zichtbare facturen</small>
          <b>{invoices ? summary.visibleCount : "—"}</b>
        </div>
        <div>
          <small>Actief totaal</small>
          <b>{invoices ? formatEurFromCents(summary.activeTotalCents) : "—"}</b>
        </div>
      </div>
      <p className="muted outgoing-summary-note">Het actieve totaal telt alleen zichtbare, niet-geannuleerde facturen. Conceptbedragen komen uit de factuurregels. Gefinaliseerde en verzonden bedragen komen uit de opgeslagen factuur.</p>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Alle uitgaande facturen</h2>
            <p>Zoek op klantnaam of factuurnummer. Concepten zonder nummer worden op klantnaam gevonden.</p>
          </div>
          <form className="outgoing-filters" action="/outgoing" method="get">
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            <label>
              Zoeken
              <input name="q" defaultValue={filters.q} placeholder="Klantnaam of factuurnummer" />
            </label>
            <label>
              Van
              <input type="date" name="from" defaultValue={filters.from} />
            </label>
            <label>
              Tot
              <input type="date" name="to" defaultValue={filters.to} />
            </label>
            <button className="secondary-button" type="submit">
              Filteren
            </button>
            {filtered && (
              <Link href="/outgoing" className="text-link">
                Filters wissen
              </Link>
            )}
          </form>
        </div>
        <div className="filter-pills customer-views">
          {outgoingStatusFilters.map((filter) => (
            <a
              key={filter.label}
              href={outgoingListHref({ ...filters, status: filter.value })}
              className={filters.status === filter.value ? "filter-active" : undefined}
            >
              {filter.label}
            </a>
          ))}
        </div>
        {dateRangeInvalid && (
          <p className="form-alert" role="alert">
            De einddatum mag niet vóór de begindatum liggen.
          </p>
        )}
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
                {visible.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <b>{invoice.numberLabel}</b>
                    </td>
                    <td>{invoice.customerName}</td>
                    <td>{formatBelgianDate(invoice.issueDate)}</td>
                    <td>{invoice.dueDate ? formatBelgianDate(invoice.dueDate) : "—"}</td>
                    <td className="amount">{invoice.totalCents === null ? "—" : formatEurFromCents(invoice.totalCents)}</td>
                    <td>
                      <span className={`status-badge ${invoice.statusTone}`}>
                        <i />
                        {invoice.statusLabel}
                      </span>
                    </td>
                    <td>
                      {invoice.canEdit || invoice.canReview || invoice.canCancel || invoice.canView ? (
                        <div className="invoice-actions">
                          {invoice.canEdit && (
                            <Link href={`/invoices/${invoice.id}/edit`} className="text-link">
                              Bewerken
                            </Link>
                          )}
                          {invoice.canReview && (
                            <Link href={`/invoices/${invoice.id}/review`} className="text-link">
                              Controleren
                            </Link>
                          )}
                          {invoice.canView && (
                            <Link href={`/invoices/${invoice.id}`} className="text-link">
                              Bekijken
                            </Link>
                          )}
                          {invoice.canCancel && (
                            <CancelDraftButton
                              invoiceId={invoice.id}
                              customerName={invoice.customerName}
                              amountLabel={invoice.totalCents === null ? "—" : formatEurFromCents(invoice.totalCents)}
                            />
                          )}
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty-cell">
                      {filtered || dateRangeInvalid ? "Geen uitgaande facturen gevonden voor deze filters." : "Geen uitgaande facturen gevonden."}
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
