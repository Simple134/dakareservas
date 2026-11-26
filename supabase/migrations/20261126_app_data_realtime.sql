-- Realtime para app_data (locales, reservas, pagos y clientes del proyecto).
-- La publicación solo tenía product_allocations, así que ninguna sesión recibía
-- cambios de los locales. La lectura ya está cubierta por la política
-- `admin_all` (is_admin()), que Realtime aplica a cada suscriptor.

alter publication supabase_realtime add table public.app_data;
