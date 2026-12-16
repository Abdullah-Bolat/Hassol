import Link from "next/link";
import { Building2, UserRound } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { customerListView } from "@/lib/customers/customers";
import { listCustomers } from "@/lib/customers/queries";

const notices: Record<string, string> = {
  opgeslagen: "De klant is opgeslagen.",
  bijgewerkt: "De klant is bijgewerkt.",
  gearchiveerd: "De klant is gearchiveerd. Bestaande facturen blijven bewaard.",
  hersteld: "De klant is hersteld en staat weer bij de actieve klanten.",
};

const errors: Record<string, string> = {
  "niet-gevonden": "Deze klant is niet gevonden of hoort niet bij je onderneming.",
};

function listHref(page: number, query: string, archived: boolean) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (archived) params.set("status", "gearchiveerd");
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value ? `/customers?${value}` : "/customers";
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; notice?: string; error?: string; status?: string }>;
}) {
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const archived = customerListView(params.status) === "archived";
  const result = await listCustomers(query, params.page, params.status);
  const notice = params.notice ? notices[params.notice] : undefined;
  const error = params.error ? errors[params.error] : undefined;
  const pageCount = result.status === "ok" ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader title="Klanten" description="Beheer de bedrijven en personen waarmee je factureert." action="Klant toevoegen" href="/customers/new" />
      {notice && <p className="form-notice customer-banner">{notice}</p>}
      {error && (
        <p className="form-alert customer-banner" role="alert">
          {error}
        </p>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{archived ? "Gearchiveerde klanten" : "Actieve klanten"}</h2>
            <p>
              {result.status === "ok"
                ? `${result.total} ${archived ? "gearchiveerde" : "actieve"} ${result.total === 1 ? "klant" : "klanten"}`
                : "Klanten konden niet worden geladen"}
            </p>
          </div>
          <form className="customer-search" action="/customers" method="get">
            {archived && <input type="hidden" name="status" value="gearchiveerd" />}
            <label>
              Zoeken
              <input name="q" defaultValue={query} placeholder="Naam, btw-nummer of e-mail" />
            </label>
            <button className="secondary-button" type="submit">
              Zoeken
            </button>
          </form>
        </div>
        <div className="filter-pills customer-views">
          <a href={listHref(1, query, false)} className={archived ? undefined : "filter-active"}>
            Actief
          </a>
          <a href={listHref(1, query, true)} className={archived ? "filter-active" : undefined}>
            Gearchiveerd
          </a>
        </div>
        {result.status === "error" ? (
          <div className="empty-state">
            <b>De klanten konden niet worden geladen.</b>
            <span>Vernieuw de pagina of voer de nieuwste migratie uit.</span>
          </div>
        ) : result.customers.length === 0 ? (
          <div className="empty-state">
            <b>{query ? "Geen klanten gevonden." : archived ? "Geen gearchiveerde klanten." : "Nog geen klanten."}</b>
            <span>{query ? "Pas je zoekopdracht aan." : archived ? "Actieve klanten kun je archiveren vanuit hun fiche." : "Voeg je eerste klant toe."}</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Naam</th>
                  <th>Btw-nummer</th>
                  <th>Gemeente</th>
                  <th>E-mailadres</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {result.customers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <div className="customer-name">
                        <span className="customer-icon">{customer.customerKind === "private" ? <UserRound size={16} /> : <Building2 size={16} />}</span>
                        <span>
                          <b>{customer.name}</b>
                          <small className="customer-kind">{customer.customerKind === "private" ? "Particulier" : "Zakelijk"}</small>
                        </span>
                      </div>
                    </td>
                    <td>{customer.vatNumber ?? "—"}</td>
                    <td>{customer.city ?? "—"}</td>
                    <td>{customer.email ?? "—"}</td>
                    <td>
                      <span className={customer.archived ? "status-badge neutral" : "status-badge success"}>
                        <i />
                        {customer.archived ? "Gearchiveerd" : "Actief"}
                      </span>
                    </td>
                    <td>
                      <Link href={`/customers/${customer.id}`} className="text-link">
                        Bewerken
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.status === "ok" && result.total > result.pageSize && (
          <div className="customer-pager">
            {result.page > 1 ? <Link href={listHref(result.page - 1, query, archived)}>Vorige</Link> : <span>Vorige</span>}
            <span>
              Pagina {Math.min(result.page, pageCount)} van {pageCount}
            </span>
            {result.page < pageCount ? <Link href={listHref(result.page + 1, query, archived)}>Volgende</Link> : <span>Volgende</span>}
          </div>
        )}
      </section>
    </>
  );
}
