import Link from "next/link";
import { Plus } from "lucide-react";

export function PageHeader({ title, description, action, href }: { title: string; description: string; action?: string; href?: string }) {
  return <div className="page-header"><div><h1>{title}</h1><p>{description}</p></div>{action && href && <Link href={href} className="primary-button"><Plus size={17}/>{action}</Link>}</div>;
}
