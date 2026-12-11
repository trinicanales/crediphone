-- Aplicada 2026-12-11 (Supabase MCP).
ALTER TABLE public.ordenes_reparacion ADD COLUMN IF NOT EXISTS tipo_pantalla text
  CHECK (tipo_pantalla IN ('original_oled','incell','sin_cambio'));
