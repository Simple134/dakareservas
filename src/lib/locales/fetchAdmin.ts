import { supabase } from "@/src/lib/supabase/client";

/** `fetch` con el token de la sesión: `/api/erp/appData` exige un administrador. */
export async function fetchAdmin(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}
