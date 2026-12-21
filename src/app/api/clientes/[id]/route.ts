import { NextResponse } from "next/server";
import { getClienteById, updateCliente, deleteCliente, setTelefonosAdicionales } from "@/lib/db/clientes";
import { getAuthContext } from "@/lib/auth/server";
import { tienePermiso } from "@/lib/permisos";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { userId, role, permisosExplicitos, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }
    if (!tienePermiso(role, permisosExplicitos, "cliente_ver")) {
      return NextResponse.json({ success: false, error: "No tienes permiso para: Ver clientes" }, { status: 403 });
    }

    const cliente = await getClienteById(id, isSuperAdmin ? undefined : (distribuidorId ?? undefined));

    if (!cliente) {
      return NextResponse.json(
        { success: false, error: "Cliente no encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: cliente,
    });
  } catch (error) {
    console.error("Error al obtener cliente:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Error al obtener cliente",
        message: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { userId, role, permisosExplicitos, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }
    if (!tienePermiso(role, permisosExplicitos, "cliente_editar")) {
      return NextResponse.json({ success: false, error: "No tienes permiso para: Editar clientes" }, { status: 403 });
    }

    const body = await request.json();
    const { telefonosAdicionales, ...resto } = body ?? {};
    // Nunca se acepta cambiar la tienda, el id ni las fechas desde el navegador
    for (const k of ["id", "distribuidor_id", "distribuidorId", "created_at", "createdAt", "updated_at", "updatedAt", "telefonos_adicionales"]) {
      delete (resto as Record<string, unknown>)[k];
    }
    for (const k of ["nombre", "apellido"] as const) {
      if (typeof (resto as Record<string, unknown>)[k] === "string") {
        (resto as Record<string, string>)[k] = ((resto as Record<string, string>)[k]).replace(/\s+/g, " ").trim();
      }
    }

    const clienteActualizado = await updateCliente(
      id,
      resto,
      isSuperAdmin ? undefined : (distribuidorId ?? undefined)
    );

    // Varios teléfonos por cliente
    if (Array.isArray(telefonosAdicionales)) {
      await setTelefonosAdicionales(
        id,
        (clienteActualizado as { distribuidor_id?: string }).distribuidor_id ?? null,
        clienteActualizado.telefono,
        telefonosAdicionales
      );
    }
    const completo = await getClienteById(id, isSuperAdmin ? undefined : (distribuidorId ?? undefined));

    return NextResponse.json({
      success: true,
      data: completo ?? clienteActualizado,
    });
  } catch (error) {
    console.error("Error al actualizar cliente:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Error al actualizar cliente",
        message: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { userId, role, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    // Decisión de Trini (2026-11-11): solo admin o super_admin pueden borrar clientes
    if (role !== "admin" && role !== "super_admin") {
      return NextResponse.json(
        { success: false, error: "Solo administradores pueden eliminar clientes" },
        { status: 403 }
      );
    }

    await deleteCliente(id, isSuperAdmin ? undefined : (distribuidorId ?? undefined));

    return NextResponse.json({
      success: true,
      message: "Cliente eliminado correctamente",
    });
  } catch (error) {
    console.error("Error al eliminar cliente:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Error al eliminar cliente",
        message: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 }
    );
  }
}
