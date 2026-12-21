"use client";

import { useState } from "react";
import { Modal } from "@/src/components/ui/modal";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { etiquetaTasa, useTasaDelDia } from "@/src/hooks/useTasaDelDia";
import { convertir, TASA_USD_DOP } from "@/src/lib/locales/moneda";

type Campo = "usd" | "dop";

const numero = (t: string) => Number(t.replace(/,/g, ""));

export function DolarHoyModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { tasa, cargando } = useTasaDelDia(open);
  // Lo último que se escribió manda; el otro campo se calcula con la tasa.
  const [editado, setEditado] = useState<{ campo: Campo; texto: string }>({
    campo: "usd",
    texto: "1",
  });

  const listo = !!tasa && !cargando;
  const valor = numero(editado.texto);
  const calculado =
    listo && editado.texto.trim() !== "" && Number.isFinite(valor)
      ? convertir(
          valor,
          editado.campo === "usd" ? "USD" : "DOP",
          editado.campo === "usd" ? "DOP" : "USD",
          tasa.venta,
        ).toFixed(2)
      : "";

  const usd = editado.campo === "usd" ? editado.texto : calculado;
  const dop = editado.campo === "dop" ? editado.texto : calculado;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Dólar hoy"
      description="Convierte entre dólares y pesos con la tasa de venta del día."
      footer={
        <Button variant="outline" onClick={onClose} className="h-11 sm:h-10">
          Cerrar
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dolar-usd">Dólares (US$)</Label>
            <Input
              id="dolar-usd"
              type="text"
              inputMode="decimal"
              numeric
              disabled={!listo}
              value={usd}
              onChange={(e) =>
                setEditado({ campo: "usd", texto: e.target.value })
              }
              className="h-11 sm:h-10"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dolar-dop">Pesos (RD$)</Label>
            <Input
              id="dolar-dop"
              type="text"
              inputMode="decimal"
              numeric
              disabled={!listo}
              value={dop}
              onChange={(e) =>
                setEditado({ campo: "dop", texto: e.target.value })
              }
              className="h-11 sm:h-10"
            />
          </div>
        </div>

        <div aria-live="polite" className="space-y-1 text-[0.8125rem]">
          {cargando && <p className="text-ink-2">Cargando la tasa del día…</p>}
          {!cargando && !tasa && (
            <p role="alert" className="text-danger">
              No se pudo obtener la tasa. Intenta de nuevo más tarde.
            </p>
          )}
          {listo && (
            <>
              <p className="text-ink">Tasa de venta: {etiquetaTasa(tasa)}</p>
              <p className="text-ink-2">
                Tasa de compra: RD${tasa.compra.toFixed(2)} por US$1
              </p>
              {tasa.fuente === "fija" && (
                <p className="text-warning">
                  No se pudo leer la tasa del Banco Central. Se usa la tasa fija
                  de RD${TASA_USD_DOP.toFixed(2)}.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
