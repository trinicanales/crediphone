import { createAdminClient } from "@/lib/supabase/admin";
import type { Cliente } from "@/types";

export interface TelefonoAdicional { telefono: string; etiqueta: string | null }

/** Teléfonos adicionales de varios clientes (un cliente puede tener varios números). */
export async function getTelefonosAdicionales(clienteIds: string[]): Promise<Record<string, TelefonoAdicional[]>> {
  const mapa: Record<string, TelefonoAdicional[]> = {};
  if (clienteIds.length === 0) return mapa;
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("cliente_telefonos")
    .select("cliente_id, telefono, etiqueta")
    .in("cliente_id", clienteIds);
  for (const t of data ?? []) {
    (mapa[t.cliente_id] ??= []).push({ telefono: t.telefono, etiqueta: t.etiqueta });
  }
  return mapa;
}

async function conTelefonos<T extends { id: string }>(clientes: T[]): Promise<(T & { telefonos_adicionales: TelefonoAdicional[] })[]> {
  const mapa = await getTelefonosAdicionales(clientes.map((c) => c.id));
  return clientes.map((c) => ({ ...c, telefonos_adicionales: mapa[c.id] ?? [] }));
}

/** Reemplaza los teléfonos adicionales de un cliente (el principal queda en clientes.telefono). */
export async function setTelefonosAdicionales(
  clienteId: string,
  distribuidorId: string | null,
  principal: string,
  lista: TelefonoAdicional[]
): Promise<void> {
  const supabase = createAdminClient();
  const dig = (s: string) => s.replace(/\D/g, "").slice(-10);
  const vistos = new Set<string>([dig(principal)]);
  const filas = [];
  for (const t of lista) {
    const d = dig(t.telefono);
    if (d.length < 7 || vistos.has(d)) continue;
    vistos.add(d);
    filas.push({ cliente_id: clienteId, distribuidor_id: distribuidorId, telefono: t.telefono.trim(), etiqueta: t.etiqueta });
  }
  const { error: errBorrar } = await supabase.from("cliente_telefonos").delete().eq("cliente_id", clienteId);
  if (errBorrar) throw errBorrar;
  if (filas.length > 0) {
    const { error } = await supabase.from("cliente_telefonos").insert(filas);
    if (error) throw error;
  }
}

export async function getClientes(distribuidorId?: string): Promise<Cliente[]> {
  const supabase = createAdminClient();
  let query = supabase
    .from("clientes")
    .select("*")
    .order("created_at", { ascending: false });

  if (distribuidorId) {
    query = query.eq("distribuidor_id", distribuidorId);
  }

  const { data, error } = await query;

  if (error) throw error;
  return (await conTelefonos((data ?? []) as { id: string }[])) as unknown as Cliente[];
}

export async function getClienteById(id: string, distribuidorId?: string): Promise<Cliente | null> {
  const supabase = createAdminClient();
  let query = supabase
    .from("clientes")
    .select("*")
    .eq("id", id);

  if (distribuidorId) {
    query = query.eq("distribuidor_id", distribuidorId);
  }

  const { data, error } = await query.single();

  if (error) {
    if (error.code === "PGRST116") return null; // Not found
    throw error;
  }
  return (await conTelefonos([data as { id: string }]))[0] as unknown as Cliente;
}

export async function createCliente(cliente: Omit<Cliente, "id" | "createdAt" | "updatedAt">): Promise<Cliente> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("clientes")
    .insert({
      distribuidor_id: cliente.distribuidorId, // FASE 21
      nombre: cliente.nombre,
      apellido: cliente.apellido,
      telefono: cliente.telefono,
      email: cliente.email,
      direccion: cliente.direccion,
      curp: cliente.curp,
      ine: cliente.ine,
    })
    .select()
    .single();

  if (error) throw error;
  return data as Cliente;
}

export async function updateCliente(id: string, cliente: Partial<Cliente>, distribuidorId?: string): Promise<Cliente> {
  const supabase = createAdminClient();
  let query = supabase
    .from("clientes")
    .update(cliente)
    .eq("id", id);

  if (distribuidorId) {
    query = query.eq("distribuidor_id", distribuidorId);
  }

  const { data, error } = await query
    .select()
    .single();

  if (error) throw error;
  return data as Cliente;
}

export async function deleteCliente(id: string, distribuidorId?: string): Promise<void> {
  const supabase = createAdminClient();
  let query = supabase
    .from("clientes")
    .delete()
    .eq("id", id);

  if (distribuidorId) {
    query = query.eq("distribuidor_id", distribuidorId);
  }

  const { error } = await query;

  if (error) throw error;
}

export async function searchClientes(query: string, distribuidorId?: string): Promise<Cliente[]> {
  const supabase = createAdminClient();
  let dbQuery = supabase
    .from("clientes")
    .select("*")
    .or(`nombre.ilike.%${query}%,apellido.ilike.%${query}%,telefono.ilike.%${query}%,curp.ilike.%${query}%`)
    .order("created_at", { ascending: false });

  if (distribuidorId) {
    dbQuery = dbQuery.eq("distribuidor_id", distribuidorId);
  }

  const { data, error } = await dbQuery;

  if (error) throw error;
  const encontrados = (data ?? []) as { id: string }[];

  // También por teléfono adicional (solo dígitos, como se capturó en cualquier formato)
  const digitosQ = query.replace(/\D/g, "");
  if (digitosQ.length >= 4) {
    let tq = supabase.from("cliente_telefonos").select("cliente_id").like("telefono_digitos", `%${digitosQ.slice(-10)}%`);
    if (distribuidorId) tq = tq.eq("distribuidor_id", distribuidorId);
    const { data: tels } = await tq;
    const nuevos = [...new Set((tels ?? []).map((t) => t.cliente_id))].filter((id) => !encontrados.some((c) => c.id === id));
    if (nuevos.length > 0) {
      const { data: extra } = await supabase.from("clientes").select("*").in("id", nuevos);
      encontrados.push(...((extra ?? []) as { id: string }[]));
    }
  }
  return (await conTelefonos(encontrados)) as unknown as Cliente[];
}
