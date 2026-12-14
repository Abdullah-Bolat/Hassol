import { PageHeader } from "@/components/page-header";
import { InvoiceTable } from "@/components/invoice-table";
import { money, invoices } from "@/lib/demo-data";

export default function OutgoingPage() {
  const rows = invoices.filter(x => x.type === "outgoing");
  return <><PageHeader title="Uitgaande facturen" description="Beheer de facturen die je naar klanten verstuurt." action="Nieuwe factuur" href="/invoices/new"/>
    <div className="mini-summary"><div><small>Facturen deze maand</small><b>{rows.length}</b></div><div><small>Gefactureerd</small><b>{money(3615)}</b></div><div><small>Te ontvangen</small><b>{money(875)}</b></div></div>
    <section className="panel"><div className="panel-heading"><div><h2>Alle uitgaande facturen</h2><p>Demo-overzicht · December 2026</p></div><div className="filter-pills"><button className="filter-active">Alle</button><button>Concept</button><button>Verzonden</button><button>Afgeleverd</button></div></div><InvoiceTable type="outgoing"/></section>
  </>;
}
