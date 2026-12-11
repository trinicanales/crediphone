"use client";

import { useState, useEffect, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { TipoPago, DesglosePagoMixto } from "@/types";
import { DollarSign, AlertCircle, ArrowRightLeft, BanknoteIcon } from "lucide-react";
import { mostrarComprobante } from "@/lib/print/mostrar-comprobante";

interface ModalAgregarAnticipoProps {
  isOpen: boolean;
  onClose: () => void;
  ordenId: string;
  ordenFolio: string;
  saldoPendiente: number;
  onSuccess: () => void;
  /** FASE 37: Si el usuario actual es técnico, se muestra aviso de traspaso */
  esTecnico?: boolean;
  /** Datos para el comprobante del cliente (ticket / WhatsApp) */
  clienteNombre?: string;
  clienteTelefono?: string | null;
  equipo?: string;
  totalOrden?: number;
  enlaceSeguimiento?: string | null;
}

export function ModalAgregarAnticipo({
  isOpen,
  onClose,
  ordenId,
  ordenFolio,
  saldoPendiente,
  onSuccess,
  esTecnico = false,
  clienteNombre,
  clienteTelefono,
  equipo,
  totalOrden = 0,
  enlaceSeguimiento,
}: ModalAgregarAnticipoProps) {
  const [monto, setMonto] = useState<number>(0);
  const [tipoPago, setTipoPago] = useState<TipoPago>("efectivo");
  const [referenciaPago, setReferenciaPago] = useState("");
  const [notas, setNotas] = useState("");

  // Desglose para pago mixto
  const [desgloseMixto, setDesgloseMixto] = useState<DesglosePagoMixto>({
    efectivo: 0,
    transferencia: 0,
    tarjeta: 0,
  });

  const [submitting, setSubmitting] = useState(false);
  // Candado inmediato contra doble clic (el estado "submitting" tarda un render en activarse)
  const enviandoRef = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      // Resetear form cuando se abre
      setMonto(0);
      setTipoPago("efectivo");
      setReferenciaPago("");
      setNotas("");
      setDesgloseMixto({ efectivo: 0, transferencia: 0, tarjeta: 0 });
      setErrors({});
    }
  }, [isOpen]);

  // Auto-calcular monto cuando es pago mixto
  useEffect(() => {
    if (tipoPago === "mixto") {
      const total =
        (desgloseMixto.efectivo || 0) +
        (desgloseMixto.transferencia || 0) +
        (desgloseMixto.tarjeta || 0);
      setMonto(total);
    }
  }, [tipoPago, desgloseMixto]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
      minimumFractionDigits: 2,
    }).format(value);
  };

  function validate(): Record<string, string> {
    const errors: Record<string, string> = {};

    if (monto <= 0) {
      errors.monto = "El monto debe ser mayor a 0";
    }

    if (totalOrden > 0 && monto > saldoPendiente) {
      errors.monto = `El anticipo (${formatCurrency(monto)}) no puede exceder el saldo pendiente (${formatCurrency(saldoPendiente)})`;
    }

    // Validar desglose mixto
    if (tipoPago === "mixto") {
      const totalDesglose =
        (desgloseMixto.efectivo || 0) +
        (desgloseMixto.transferencia || 0) +
        (desgloseMixto.tarjeta || 0);

      if (totalDesglose <= 0) {
        errors.desglose = "Debe especificar al menos un método de pago";
      }
    }

    return errors;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (enviandoRef.current) return;
    enviandoRef.current = true;

    try {
      setSubmitting(true);
      setErrors({});

      const payload = {
        monto,
        tipoPago,
        desgloseMixto: tipoPago === "mixto" ? desgloseMixto : undefined,
        referenciaPago: referenciaPago || undefined,
        notas: notas || undefined,
      };

      const response = await fetch(`/api/reparaciones/${ordenId}/anticipos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!result.success) {
        throw new Error(result.error || "Error al registrar anticipo");
      }

      onSuccess();

      // Comprobante para el cliente (ticket térmico o WhatsApp)
      const anticipoId: string = String(result.data?.id ?? "");
      mostrarComprobante({
        tipo: "anticipo",
        folioRecibo: anticipoId ? `ANT-${anticipoId.replace(/-/g, "").slice(0, 8).toUpperCase()}` : `ANT-${Date.now().toString(36).toUpperCase()}`,
        folioReferencia: ordenFolio,
        fecha: new Date(),
        clienteNombre: clienteNombre || "Cliente",
        clienteTelefono,
        descripcion: equipo,
        monto,
        total: totalOrden,
        saldoRestante: Math.max(0, saldoPendiente - monto),
        metodoPago: tipoPago,
        referencia: referenciaPago || undefined,
        pendienteConfirmacion: Boolean(result.requiereConfirmacion),
        enlaceSeguimiento,
      });
      onClose();
    } catch (error) {
      console.error("Error al agregar anticipo:", error);
      setErrors({
        submit:
          error instanceof Error ? error.message : "Error al registrar anticipo",
      });
    } finally {
      setSubmitting(false);
      enviandoRef.current = false;
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Agregar Anticipo - ${ordenFolio}`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Info del Saldo */}
        <div className="rounded-lg p-4" style={{ background: "var(--color-accent-light)", border: "1px solid var(--color-accent)" }}>
          <div className="flex items-center gap-3">
            <DollarSign className="w-5 h-5" style={{ color: "var(--color-accent)" }} />
            <div>
              <p className="text-sm" style={{ color: "var(--color-accent)" }}>{totalOrden > 0 ? "Saldo Pendiente" : "Sin presupuesto todavía"}</p>
              <p className="text-xl font-bold" style={{ color: "var(--color-text-primary)", fontFamily: "var(--font-data)" }}>
                {totalOrden > 0 ? formatCurrency(saldoPendiente) : "El anticipo se descuenta del total"}
              </p>
            </div>
          </div>
        </div>

        {/* Tipo de Pago */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Tipo de Pago
          </label>
          <select
            value={tipoPago}
            onChange={(e) => setTipoPago(e.target.value as TipoPago)}
            className="w-full px-4 py-2 rounded-lg focus:outline-none"
            style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
          >
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="deposito">Depósito bancario</option>
            <option value="tarjeta">Tarjeta</option>
            <option value="mixto">Pago Mixto</option>
          </select>
        </div>

        {/* FASE 38: Aviso de confirmación para transferencia / depósito */}
        {(tipoPago === "transferencia" || tipoPago === "deposito") && (
          <div className="rounded-xl p-4" style={{ background: "var(--color-info-bg)", border: "1px solid var(--color-info)" }}>
            <div className="flex items-start gap-3">
              <BanknoteIcon className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--color-info)" }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--color-info-text)" }}>
                  Requiere confirmación del administrador
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--color-info-text)" }}>
                  El anticipo se registrará como <strong>pendiente de verificación</strong>. El admin recibirá un aviso y deberá confirmar que el {tipoPago === "transferencia" ? "la transferencia" : "el depósito"} aparece en el estado de cuenta bancario antes de que entre a caja.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* FASE 37: Aviso de traspaso para técnico con efectivo */}
        {esTecnico && tipoPago === "efectivo" && (
          <div className="rounded-xl p-4" style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning)" }}>
            <div className="flex items-start gap-3">
              <ArrowRightLeft className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--color-warning)" }} />
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--color-warning-text)" }}>
                  Traspaso de efectivo requerido
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--color-warning-text)" }}>
                  Al registrar, el sistema avisará al vendedor para que confirme la recepción del dinero. El efectivo entra a caja cuando el vendedor confirme. <strong>Entrega el dinero físico al vendedor de inmediato.</strong>
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Monto o Desglose Mixto */}
        {tipoPago === "mixto" ? (
          <div>
            <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
              Desglose de Pago Mixto
            </label>
            <div className="space-y-3 p-4 rounded-lg" style={{ background: "var(--color-bg-elevated)" }}>
              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--color-text-secondary)" }}>
                  Efectivo
                </label>
                <Input
                  type="number"
                  value={desgloseMixto.efectivo || 0}
                  onChange={(e) =>
                    setDesgloseMixto({
                      ...desgloseMixto,
                      efectivo: Number(e.target.value),
                    })
                  }
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--color-text-secondary)" }}>
                  Transferencia
                </label>
                <Input
                  type="number"
                  value={desgloseMixto.transferencia || 0}
                  onChange={(e) =>
                    setDesgloseMixto({
                      ...desgloseMixto,
                      transferencia: Number(e.target.value),
                    })
                  }
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--color-text-secondary)" }}>
                  Tarjeta
                </label>
                <Input
                  type="number"
                  value={desgloseMixto.tarjeta || 0}
                  onChange={(e) =>
                    setDesgloseMixto({
                      ...desgloseMixto,
                      tarjeta: Number(e.target.value),
                    })
                  }
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                />
              </div>

              <div className="pt-3 mt-3" style={{ borderTop: "1px solid var(--color-border-subtle)" }}>
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium" style={{ color: "var(--color-text-secondary)" }}>
                    Total:
                  </span>
                  <span className="text-lg font-bold" style={{ color: "var(--color-accent)", fontFamily: "var(--font-data)" }}>
                    {formatCurrency(monto)}
                  </span>
                </div>
              </div>
            </div>
            {errors.desglose && (
              <p className="mt-1 text-sm" style={{ color: "var(--color-danger)" }}>{errors.desglose}</p>
            )}
          </div>
        ) : (
          <div>
            <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
              Monto del Anticipo
            </label>
            <Input
              type="number"
              value={monto}
              onChange={(e) => setMonto(Number(e.target.value))}
              min="0"
              step="0.01"
              placeholder="0.00"
              error={errors.monto}
              required
            />
          </div>
        )}

        {/* Referencia de Pago */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Referencia de Pago (Opcional)
          </label>
          <Input
            type="text"
            value={referenciaPago}
            onChange={(e) => setReferenciaPago(e.target.value)}
            placeholder="Ej: Últimos 4 dígitos, número de transacción"
          />
          <p className="mt-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
            Para tarjetas: últimos 4 dígitos. Para transferencias: número de
            operación
          </p>
        </div>

        {/* Notas */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Notas (Opcional)
          </label>
          <textarea
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            className="w-full px-4 py-2 rounded-lg focus:outline-none"
            style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
            rows={3}
            placeholder="Observaciones sobre el pago"
          />
        </div>

        {/* Advertencia si excede el saldo */}
        {totalOrden > 0 && monto > saldoPendiente && (
          <div className="rounded-lg p-4" style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning)" }}>
            <div className="flex gap-3">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "var(--color-warning)" }} />
              <div>
                <p className="text-sm font-medium" style={{ color: "var(--color-warning-text)" }}>
                  El monto excede el saldo pendiente
                </p>
                <p className="text-sm mt-1" style={{ color: "var(--color-warning-text)" }}>
                  El anticipo de {formatCurrency(monto)} es mayor que el saldo
                  pendiente de {formatCurrency(saldoPendiente)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error General */}
        {errors.submit && (
          <div className="rounded-lg p-4" style={{ background: "var(--color-danger-bg)", border: "1px solid var(--color-danger)" }}>
            <p className="text-sm" style={{ color: "var(--color-danger-text)" }}>{errors.submit}</p>
          </div>
        )}

        {/* Botones */}
        <div className="flex gap-3 pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={submitting}
            className="flex-1"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting}
            className="flex-1"
          >
            {submitting ? "Registrando..." : "Registrar Anticipo"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
