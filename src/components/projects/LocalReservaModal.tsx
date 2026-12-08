"use client";

import { useState } from "react";
import {
  X,
  FileText,
  ExternalLink,
  Loader2,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  Receipt,
} from "lucide-react";
import type { AppData } from "@/src/types/erp";
import { archivarPagoDeReserva } from "@/src/lib/locales/pagosReserva";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ReservaData {
  id: string;
  locales_id: number;
  status: "approved" | "pending" | string;
  currency: string;
  payment_method: string;
  user_type: "fisica" | "juridica" | string;
  persona_fisica_id: string;
  persona_juridica_id: string;
  product_id: string;
  cotizacion_url: string;
  created_at: string;
}

export interface PaymentData {
  id: string;
  allocation_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  receipt_url: string;
  status: "approved" | "rejected" | string;
  created_at: string;
  updated_at: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const formatCurrency = (amount: number, currency: string) =>
  new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: currency === "USD" ? "USD" : "DOP",
    minimumFractionDigits: 2,
  }).format(amount);

const formatDate = (dateStr: string) => {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const StatusBadge = ({ status }: { status: string }) => {
  if (status === "approved")
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-success-soft text-success">
        <CheckCircle2 className="w-3 h-3" /> Aprobado
      </span>
    );
  if (status === "rejected")
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-danger-soft text-danger">
        <XCircle className="w-3 h-3" /> Rechazado
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-warning-soft text-warning">
      <Clock className="w-3 h-3" /> Pendiente
    </span>
  );
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface LocalReservaModalProps {
  localId: number;
  localLevel: number;
  localArea: number;
  reserva: AppData;
  payments: AppData[];
  onClose: () => void;
  onReservaUpdated: (updated: AppData) => void;
  onPaymentUpdated: (updated: AppData) => void;
  onPaymentDeleted: (id: number) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function LocalReservaModal({
  localId,
  localLevel,
  localArea,
  reserva,
  payments,
  onClose,
  onReservaUpdated,
  onPaymentUpdated,
  onPaymentDeleted,
}: LocalReservaModalProps) {
  const reservaData = reserva.data as ReservaData;

  const [reservaStatus, setReservaStatus] = useState(reservaData.status);
  const [savingReserva, setSavingReserva] = useState(false);

  const [paymentStatuses, setPaymentStatuses] = useState<
    Record<number, string>
  >(() =>
    Object.fromEntries(
      payments.map((p) => [p.id, (p.data as PaymentData).status]),
    ),
  );
  const [savingPayment, setSavingPayment] = useState<number | null>(null);
  const [deletingPayment, setDeletingPayment] = useState<number | null>(null);

  const approvedPayments = payments.filter(
    (p) => (p.data as PaymentData).status === "approved",
  );
  const totalApproved = approvedPayments.reduce(
    (sum, p) => sum + (p.data as PaymentData).amount,
    0,
  );

  const handleSaveReserva = async () => {
    if (reservaStatus === reservaData.status) return;
    setSavingReserva(true);
    try {
      const res = await fetchAdmin("/api/erp/appData", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: reserva.id,
          appId: reserva.appId,
          type: reserva.type,
          data: { ...reservaData, status: reservaStatus },
          strategy: "replace",
        }),
      });
      if (!res.ok) throw new Error("Error al guardar");
      const updated = await res.json();
      onReservaUpdated(updated);
    } catch (err) {
      console.error(err);
      alert("Error al actualizar la reserva");
    } finally {
      setSavingReserva(false);
    }
  };

  const handleSavePaymentStatus = async (payment: AppData) => {
    const newStatus = paymentStatuses[payment.id];
    const currentStatus = (payment.data as PaymentData).status;
    if (newStatus === currentStatus) return;
    setSavingPayment(payment.id);
    try {
      const res = await fetchAdmin("/api/erp/appData", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: payment.id,
          appId: payment.appId,
          type: payment.type,
          data: { ...(payment.data as PaymentData), status: newStatus },
          strategy: "replace",
        }),
      });
      if (!res.ok) throw new Error("Error al guardar");
      const updated = await res.json();
      onPaymentUpdated(updated);
    } catch (err) {
      console.error(err);
      alert("Error al actualizar el pago");
    } finally {
      setSavingPayment(null);
    }
  };

  const handleDeletePayment = async (payment: AppData) => {
    if (
      !confirm(
        "¿Eliminar este pago? Deja de contar en el estado de cuenta; el registro se conserva en la base.",
      )
    )
      return;
    setDeletingPayment(payment.id);
    try {
      await archivarPagoDeReserva(payment);
      onPaymentDeleted(payment.id);
    } catch (err) {
      console.error(err);
      alert("Error al eliminar el pago");
    } finally {
      setDeletingPayment(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-[oklch(21%_0.021_250_/_0.45)] flex items-center justify-center z-50 p-4">
      <div className="bg-paper rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-rule shrink-0">
          <div>
            <h2 className="text-lg font-semibold text-ink">
              Reserva — Local #{localId}
            </h2>
            <p className="text-sm text-ink-3">
              Nivel {localLevel} • {localArea?.toFixed(2)} m²
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-ink-3 hover:text-ink-2 rounded-lg hover:bg-paper-3 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-6 space-y-6">
          {/* Reserva Details */}
          <div className="bg-paper-2 rounded-lg p-4 space-y-3">
            <p className="text-xs font-semibold text-ink-3 uppercase tracking-wide">
              Información de la Reserva
            </p>

            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div>
                <span className="text-ink-3">Fecha:</span>{" "}
                <span className="font-medium text-ink">
                  {formatDate(reservaData.created_at)}
                </span>
              </div>
              <div>
                <span className="text-ink-3">Tipo cliente:</span>{" "}
                <span className="font-medium text-ink capitalize">
                  Persona {reservaData.user_type}
                </span>
              </div>
              <div>
                <span className="text-ink-3">Moneda:</span>{" "}
                <span className="font-medium text-ink">
                  {reservaData.currency}
                </span>
              </div>
              <div>
                <span className="text-ink-3">Método de pago:</span>{" "}
                <span className="font-medium text-ink">
                  {reservaData.payment_method || "—"}
                </span>
              </div>
            </div>

            {reservaData.cotizacion_url && (
              <a
                href={reservaData.cotizacion_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-info hover:text-info font-medium"
              >
                <FileText className="w-4 h-4" />
                Ver cotización
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {/* Estado editable */}
            <div className="flex items-center gap-3 pt-1">
              <label className="text-sm text-ink-3">Estado:</label>
              <select
                value={reservaStatus}
                onChange={(e) => setReservaStatus(e.target.value)}
                className="px-3 py-1.5 text-sm border border-rule-strong rounded-lg focus:ring-2 focus:ring-gold focus:border-transparent"
              >
                <option value="approved">Aprobado</option>
                <option value="pending">Pendiente</option>
              </select>
              {reservaStatus !== reservaData.status && (
                <button
                  onClick={handleSaveReserva}
                  disabled={savingReserva}
                  className="px-3 py-1.5 text-sm font-medium text-white bg-shell rounded-lg hover:bg-shell-3 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {savingReserva && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Guardar
                </button>
              )}
            </div>
          </div>

          {/* Payments */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-ink-3 uppercase tracking-wide">
                Pagos ({payments.length})
              </p>
              {approvedPayments.length > 0 && (
                <p className="text-sm font-semibold text-success">
                  Total aprobado:{" "}
                  {formatCurrency(
                    totalApproved,
                    (approvedPayments[0].data as PaymentData).currency,
                  )}
                </p>
              )}
            </div>

            {payments.length === 0 ? (
              <div className="text-center py-8 text-ink-3 text-sm">
                No hay pagos registrados para esta reserva
              </div>
            ) : (
              <div className="space-y-2">
                {payments.map((payment) => {
                  const pd = payment.data as PaymentData;
                  const currentStatus =
                    paymentStatuses[payment.id] ?? pd.status;
                  const isDirty = currentStatus !== pd.status;
                  const isDeleting = deletingPayment === payment.id;
                  const isSaving = savingPayment === payment.id;

                  return (
                    <div
                      key={payment.id}
                      className="border border-rule rounded-lg p-3 flex items-start gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="font-semibold text-ink">
                            {formatCurrency(pd.amount, pd.currency)}
                          </span>
                          <span className="text-xs text-ink-3">
                            {pd.currency}
                          </span>
                          <StatusBadge status={pd.status} />
                        </div>
                        <div className="flex items-center gap-4 text-xs text-ink-3 flex-wrap">
                          <span>{formatDate(pd.created_at)}</span>
                          {pd.payment_method && pd.payment_method !== "N/A" && (
                            <span className="capitalize">
                              {pd.payment_method}
                            </span>
                          )}
                          {pd.receipt_url && (
                            <a
                              href={pd.receipt_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-info hover:text-info"
                            >
                              <Receipt className="w-3 h-3" />
                              Comprobante
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Los pagos del embudo (id negativo) son de solo lectura */}
                      {payment.id > 0 && (
                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            value={currentStatus}
                            onChange={(e) =>
                              setPaymentStatuses((prev) => ({
                                ...prev,
                                [payment.id]: e.target.value,
                              }))
                            }
                            className="px-2 py-1 text-xs border border-rule-strong rounded-lg focus:ring-2 focus:ring-gold"
                          >
                            <option value="approved">Aprobado</option>
                            <option value="rejected">Rechazado</option>
                          </select>
                          {isDirty && (
                            <button
                              onClick={() => handleSavePaymentStatus(payment)}
                              disabled={isSaving}
                              className="p-1.5 text-xs text-white bg-shell rounded-lg hover:bg-shell-3 disabled:opacity-50"
                            >
                              {isSaving ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                "Guardar"
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => handleDeletePayment(payment)}
                            disabled={isDeleting}
                            className="p-1.5 text-ink-3 hover:text-danger transition-colors rounded disabled:opacity-50"
                            title="Eliminar pago"
                          >
                            {isDeleting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end px-6 py-4 border-t border-rule shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-ink-2 border border-rule-strong rounded-lg hover:bg-paper-2 transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
