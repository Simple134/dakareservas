"use client";

import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Banknote, CreditCard, Building2, Upload } from "lucide-react";
import { Modal } from "@/src/components/ui/modal";
import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { etiquetaTasa, useTasaDelDia } from "@/src/hooks/useTasaDelDia";
import { repartirPago } from "@/src/lib/pagos/repartir";

export interface FacturaGrupo {
  id: number;
  invoiceNumber: string;
  date: string;
  dueToPay: number;
}

interface PayGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  type: "sale" | "purchase";
  beneficiaryName: string;
  currency?: string;
  invoices: FacturaGrupo[];
  /** Todo quedó pagado: el padre refresca y cierra. */
  onSuccess: () => void;
  /** Pago incompleto: el padre refresca; el modal queda abierto con el detalle. */
  onPartial: () => void;
}

interface FormData {
  paymentMethod: "CASH" | "TRANSFER" | "CARD";
  amount: number;
  reference?: string;
  description?: string;
  date?: string;
}

const METODOS = [
  { id: "CASH", label: "Efectivo", icon: Banknote },
  { id: "TRANSFER", label: "Transferencia", icon: Building2 },
  { id: "CARD", label: "Tarjeta", icon: CreditCard },
] as const;

const CAMPO =
  "h-10 w-full rounded-[8px] border border-rule-strong bg-paper px-3 text-[0.8125rem] text-ink placeholder:text-ink-3 transition-colors duration-[120ms] hover:border-ink-3 focus:border-gold focus:outline-2 focus:outline-offset-[-1px] focus:outline-gold";

const FORM_ID = "registrar-pago-grupo";

export function PayGroupModal({
  isOpen,
  onClose,
  type,
  beneficiaryName,
  currency,
  invoices,
  onSuccess,
  onPartial,
}: PayGroupModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [incompleto, setIncompleto] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const totalPendiente = useMemo(
    () => Math.round(invoices.reduce((s, f) => s + f.dueToPay * 100, 0)) / 100,
    [invoices],
  );

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormData>({
    defaultValues: {
      amount: totalPendiente,
      date: new Date().toISOString().split("T")[0],
      paymentMethod: "CASH",
    },
  });

  const metodo = watch("paymentMethod");
  const monto = Number(watch("amount")) || 0;
  const moneda = currency === "USD" ? "USD" : "DOP";
  const { tasa: tasaDia } = useTasaDelDia(isOpen && moneda === "USD");
  const esVenta = type === "sale";

  const { reparto, errorReparto } = useMemo(() => {
    try {
      return {
        reparto: repartirPago(
          invoices.map((f) => ({
            id: f.id,
            fecha: f.date,
            pendiente: f.dueToPay,
          })),
          monto,
        ),
        errorReparto: null,
      };
    } catch (e) {
      return {
        reparto: null,
        errorReparto: e instanceof Error ? e.message : "Monto no válido",
      };
    }
  }, [invoices, monto]);

  const formatCurrency = (n: number, mon: "USD" | "DOP" = moneda) =>
    new Intl.NumberFormat("es-DO", {
      style: "currency",
      currency: mon,
      minimumFractionDigits: 2,
    }).format(n);

  const porId = new Map(invoices.map((f) => [f.id, f]));
  const filas =
    reparto ??
    [...invoices]
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .map((f) => ({ id: f.id, monto: 0, restante: f.dueToPay }));

  const onSubmit = async (data: FormData) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      let metadata:
        { files: { s3Key: string; fileName: string }[] } | undefined;
      if ((metodo === "TRANSFER" || metodo === "CARD") && selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);
        const up = await fetch("/api/erp/uploadFile", {
          method: "POST",
          body: formData,
        });
        if (!up.ok) throw new Error("Error al subir el comprobante");
        const upData = await up.json();
        metadata = {
          files: [
            {
              s3Key: upData.file.public || upData.file.url,
              fileName: selectedFile.name,
            },
          ],
        };
      }

      const response = await fetch("/api/erp/pendingRecord/payGroup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pendingRecordIds: invoices.map((f) => f.id),
          amount: data.amount,
          paymentMethod: data.paymentMethod,
          accountId: 165,
          reference: data.reference,
          description: data.description,
          date: data.date
            ? new Date(data.date).toISOString()
            : new Date().toISOString(),
          metadata,
        }),
      });
      const json = await response.json().catch(() => ({}));

      if (response.ok) {
        onSuccess();
        return;
      }
      const pagadas: { id: number; monto: number }[] = json.data?.pagadas ?? [];
      if (pagadas.length) {
        const nombres = pagadas
          .map((p) => porId.get(p.id)?.invoiceNumber ?? p.id)
          .join(", ");
        const falloNum = porId.get(json.data?.fallo?.id)?.invoiceNumber;
        setIncompleto(
          `Se registraron ${pagadas.length} de ${invoices.length} pagos (${nombres}). ` +
            `Falló ${falloNum ?? "una factura"}: ${json.details ?? "error desconocido"}. ` +
            "Las demás no se tocaron; revisa y repite el pago solo con las pendientes.",
        );
        onPartial();
        return;
      }
      throw new Error(json.details || "Error al procesar el pago");
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Error al procesar el pago",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const titulo = esVenta
    ? "Registrar cobro en grupo"
    : "Registrar pago en grupo";

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      busy={isSubmitting}
      title={titulo}
      description={`${beneficiaryName} · ${invoices.length} facturas`}
      footer={
        incompleto ? (
          <Button onClick={onClose}>Cerrar</Button>
        ) : (
          <>
            {submitError && (
              <p
                role="alert"
                className="mr-auto text-[0.75rem] text-danger sm:max-w-xs"
              >
                {submitError}
              </p>
            )}
            <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form={FORM_ID}
              loading={isSubmitting}
              disabled={isSubmitting || Boolean(errorReparto)}
            >
              {esVenta ? "Registrar cobro" : "Registrar pago"}
            </Button>
          </>
        )
      }
    >
      {incompleto ? (
        <p role="alert" className="text-[0.8125rem] text-danger">
          {incompleto}
        </p>
      ) : (
        <form
          id={FORM_ID}
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-5"
        >
          <div className="rounded-lg border border-rule bg-paper-2 p-4">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-medium text-ink-2">
                Reparto (más antigua primero)
              </h3>
              <p className="tabular text-xs text-ink-3">
                Pendiente: {formatCurrency(totalPendiente)}
              </p>
            </div>
            <ul className="divide-y divide-rule">
              {filas.map((p) => {
                const f = porId.get(p.id);
                if (!f) return null;
                return (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 py-2 text-[0.8125rem]"
                  >
                    <div className="min-w-0">
                      <p className="tabular truncate font-medium text-ink">
                        {f.invoiceNumber}
                      </p>
                      <p className="tabular text-xs text-ink-3">
                        {f.date} · pendiente {formatCurrency(f.dueToPay)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {reparto && p.monto === 0 && (
                        <Badge variant="default">Sin pago</Badge>
                      )}
                      {reparto && p.monto > 0 && p.restante > 0 && (
                        <Badge variant="warning">Parcial</Badge>
                      )}
                      <span className="tabular font-mono font-semibold text-ink">
                        {formatCurrency(p.monto)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <span className="mb-2 block text-sm font-medium text-ink-2">
              Método de pago *
            </span>
            <div className="grid grid-cols-3 gap-3">
              {METODOS.map(({ id, label, icon: Icono }) => (
                <label
                  key={id}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 p-3 transition-all has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold ${
                    metodo === id
                      ? "border-info bg-info-soft"
                      : "border-rule hover:border-rule-strong"
                  }`}
                >
                  <input
                    type="radio"
                    value={id}
                    {...register("paymentMethod", { required: true })}
                    className="sr-only"
                  />
                  <Icono className="h-5 w-5" />
                  <span className="text-sm font-medium">{label}</span>
                </label>
              ))}
            </div>
          </div>

          {(metodo === "TRANSFER" || metodo === "CARD") && (
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink-2">
                Comprobante de pago
              </span>
              <label className="flex h-32 w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-rule-strong bg-paper-2 transition-colors hover:bg-paper-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold">
                <Upload className="mb-2 h-8 w-8 text-ink-3" />
                <p className="text-sm text-ink-3">
                  {selectedFile
                    ? selectedFile.name
                    : "Clic para subir comprobante"}
                </p>
                <input
                  type="file"
                  className="sr-only"
                  accept="image/*,application/pdf"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          )}

          <div>
            <label
              htmlFor="grupo-monto"
              className="mb-1.5 block text-sm font-medium text-ink-2"
            >
              {esVenta ? "Monto a cobrar *" : "Monto a pagar *"}
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-ink-3">
                {moneda === "USD" ? "US$" : "RD$"}
              </span>
              <input
                id="grupo-monto"
                type="number"
                step="0.01"
                {...register("amount", {
                  required: "El monto es requerido",
                  valueAsNumber: true,
                })}
                className={`${CAMPO} pl-12`}
                placeholder="0.00"
              />
            </div>
            {(errors.amount || errorReparto) && (
              <p className="mt-1 text-sm text-danger">
                {errors.amount?.message ?? errorReparto}
              </p>
            )}
            <p className="mt-1 text-xs text-ink-3">
              Máximo: {formatCurrency(totalPendiente)}
            </p>
            {moneda === "USD" && tasaDia && (
              <p className="tabular mt-1 text-xs text-ink-2">
                Tasa del día: {etiquetaTasa(tasaDia)}
                {monto > 0 &&
                  ` · ≈ ${formatCurrency(monto * tasaDia.venta, "DOP")}`}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="grupo-ref"
              className="mb-1.5 block text-sm font-medium text-ink-2"
            >
              Referencia *
            </label>
            <input
              id="grupo-ref"
              type="text"
              {...register("reference", {
                required: "El número de referencia es requerido",
              })}
              className={CAMPO}
              placeholder="Número de referencia, cheque, etc."
            />
            {errors.reference && (
              <p className="mt-1 text-sm text-danger">
                {errors.reference.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="grupo-desc"
              className="mb-1.5 block text-sm font-medium text-ink-2"
            >
              Descripción
            </label>
            <textarea
              id="grupo-desc"
              {...register("description")}
              rows={3}
              className={`${CAMPO} h-auto min-h-20 resize-none py-2`}
              placeholder="Notas adicionales sobre el pago..."
            />
          </div>

          <div>
            <label
              htmlFor="grupo-fecha"
              className="mb-1.5 block text-sm font-medium text-ink-2"
            >
              Fecha del pago
            </label>
            <input
              id="grupo-fecha"
              type="date"
              {...register("date")}
              className={CAMPO}
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
