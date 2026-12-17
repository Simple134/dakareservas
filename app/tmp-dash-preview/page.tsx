import { getAppData, getDivisions } from "@/src/lib/data/entities";
import { listPlans } from "@/src/lib/data/paymentPlans";
import { Vista } from "./Vista";
export const dynamic = "force-dynamic";
export default async function P({ searchParams }: { searchParams: Promise<{ falla?: string }> }) {
  const { falla = "" } = await searchParams;
  const d = (await getDivisions()).find((x) => x.metadata?.unique_id)!;
  const datos: Record<string, unknown[]> = { User: [] };
  for (const type of ["locales", "reservas", "payments"])
    datos[type] = (await getAppData(d.metadata!.unique_id as string, { type })).appData.map((r) => {
      const data = { ...(r.data as Record<string, unknown>) };
      for (const k of Object.keys(data)) if (/client|name|email|phone|rnc|cedula|url/i.test(k)) delete data[k];
      return { ...r, data };
    });
  const p: unknown = await listPlans();
  const planes = Array.isArray(p) ? p : ((p as { plans?: unknown })?.plans ?? []);
  return <Vista datos={datos} planes={JSON.parse(JSON.stringify(planes))} falla={falla} />;
}
