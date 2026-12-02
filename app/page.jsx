import Link from "next/link";
import { notFound } from "next/navigation";
import { tools } from "@/lib/tools";
import ToolRunner from "@/components/ToolRunner";

export const dynamicParams = false;

export function generateStaticParams() {
  return tools.filter((t) => t.ready).map((t) => ({ tool: t.slug }));
}

export async function generateMetadata({ params }) {
  const { tool } = await params;
  const t = tools.find((x) => x.slug === tool);
  return t ? { title: t.name, description: t.short } : {};
}

const backStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  marginBottom: 16,
  padding: "8px 14px",
  border: "1px solid rgba(127,127,127,.4)",
  borderRadius: 999,
  color: "inherit",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 600,
};

export default async function ToolPage({ params }) {
  const { tool } = await params;
  const t = tools.find((x) => x.slug === tool && x.ready);
  if (!t) notFound();
  return (
    <section className="toolpage">
      <Link href="/" style={backStyle} aria-label="Back to all tools">
        <span aria-hidden="true">&larr;</span> All tools
      </Link>
      <h1>{t.name}</h1>
      <p className="lead">{t.short}</p>
      <ToolRunner tool={t} />
    </section>
  );
}
