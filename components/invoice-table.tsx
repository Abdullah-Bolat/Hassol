import Link from "next/link";
import { ArrowUpRight, ArrowDownLeft, MoreHorizontal } from "lucide-react";
import { invoices, money, type Invoice } from "@/lib/demo-data";
import { StatusBadge } from "@/components/status-badge";

export function InvoiceTable({ type, limit }: { type?: "incoming" | "outgoing"; limit?: number }) {
  const rows = invoices.filter((x) => !type || x.type === type).slice(0, limit);
  return <div className="table-wrap"><table><thead><tr><th>Factuur</th><th>Tegenpartij</th><th>Factuurdatum</th><th>Bedrag</th><th>Status</th><th></th></tr></thead><tbody>
    {rows.map((invoice: Invoice) => <tr key={invoice.id}>
      <td><b>{invoice.number}</b><small className="mobile-sub">{invoice.dueDate}</small></td>
      <td>{invoice.party}</td><td>{invoice.date}</td><td className="amount">{money(invoice.amount)}</td><td><StatusBadge status={invoice.status}/></td>
      <td><button className="icon-button" aria-label="Meer opties"><MoreHorizontal size={18}/></button></td>
    </tr>)}
    {rows.length === 0 && <tr><td colSpan={6} className="empty-cell">Geen facturen gevonden.</td></tr>}
  </tbody></table></div>;
}
