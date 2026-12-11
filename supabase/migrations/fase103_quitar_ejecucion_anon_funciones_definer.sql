-- Aplicada 2026-12-11 (Supabase MCP). Aviso de seguridad: funciones SECURITY DEFINER ejecutables sin sesion (anon).
REVOKE ALL ON FUNCTION public.can_access_distribuidor(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_distribuidor_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_distribuidor_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_distribuidor(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_distribuidor_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_distribuidor_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.calcular_desempeno_cobrador(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calcular_desempeno_cobrador(uuid, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.verify_contrato(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_contrato(text) TO service_role;
