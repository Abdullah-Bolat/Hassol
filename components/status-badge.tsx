import type { InvoiceStatus } from "@/lib/demo-data";

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const styles: Record<InvoiceStatus, string> = {
    "Te betalen": "warning", "Betaald": "success", "Vervallen": "danger",
    "Afgeleverd": "success", "Concept": "neutral", "Geweigerd": "danger"
  };
  return <span className={`status-badge ${styles[status]}`}><i/>{status}</span>;
}
