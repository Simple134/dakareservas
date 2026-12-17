"use client";
import { useEffect, useState } from "react";
import { ErpProvider } from "@/src/context/ErpContext";
import { DashboardView } from "@/src/components/dashboard/DashboardView";
export function Vista({ datos, planes, falla }: { datos: Record<string, unknown[]>; planes: unknown; falla: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input instanceof Request ? input.url : input);
      const j = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s });
      if (u.includes("/api/erp/appData")) return falla === "locales" ? j({}, 500) : j({ appData: datos[new URL(u, location.href).searchParams.get("type")!] ?? [] });
      if (u.includes("/api/erp/paymentPlans")) return falla === "planes" ? j({}, 500) : j({ plans: planes, ambiguos: [] });
      return real(input, init);
    };
    setTimeout(() => setOk(true), 0);
    return () => { window.fetch = real; };
  }, [datos, planes, falla]);
  return ok ? <ErpProvider><DashboardView /></ErpProvider> : null;
}
