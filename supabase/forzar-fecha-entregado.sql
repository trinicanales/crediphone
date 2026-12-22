-- Aplicada en Supabase el 2026-12-21 (migracion: forzar_fecha_entregado_en_ordenes_reparacion)
-- Toda orden que pase a (o se guarde como) 'entregado' queda siempre con fecha de entrega.
-- Solo actua en INSERT/UPDATE futuros; no modifica filas existentes.
create or replace function public.forzar_fecha_entregado()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.estado = 'entregado' then
    if new.fecha_entregado is null then
      new.fecha_entregado := coalesce(new.fecha_entrega, now());
    end if;
    if new.fecha_entrega is null then
      new.fecha_entrega := new.fecha_entregado;
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists trigger_forzar_fecha_entregado on public.ordenes_reparacion;
create trigger trigger_forzar_fecha_entregado before insert or update on public.ordenes_reparacion
  for each row execute function public.forzar_fecha_entregado();
