-- Aplicada 2026-12-11 (Supabase MCP).
ALTER TABLE public.ventas DROP CONSTRAINT IF EXISTS ventas_metodo_pago_check;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_metodo_pago_check
  CHECK (metodo_pago = ANY (ARRAY['efectivo','transferencia','tarjeta','mixto','credito']::text[]));
DROP FUNCTION IF EXISTS public.incrementar_stock(uuid, integer);
CREATE FUNCTION public.incrementar_stock(p_producto_id uuid, p_cantidad integer)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  UPDATE productos SET stock = stock + p_cantidad, updated_at = now() WHERE id = p_producto_id;
$$;
REVOKE EXECUTE ON FUNCTION public.incrementar_stock(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.incrementar_stock(uuid, integer) TO service_role;
