-- Aplicada 2026-12-11. Permite estado 'cerrado' en solicitudes_cambio_precio (se cierran solas al entregar la orden).
ALTER TABLE public.solicitudes_cambio_precio DROP CONSTRAINT IF EXISTS solicitudes_cambio_precio_estado_check;
ALTER TABLE public.solicitudes_cambio_precio ADD CONSTRAINT solicitudes_cambio_precio_estado_check CHECK (estado = ANY (ARRAY['pendiente'::text, 'aprobado'::text, 'rechazado'::text, 'cerrado'::text]));
