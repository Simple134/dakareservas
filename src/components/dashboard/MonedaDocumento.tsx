"use client";

import { useEffect } from "react";
import { FieldError } from "@/src/components/ui/modal";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/native-select";
import { etiquetaTasa, useTasaDelDia } from "@/src/hooks/useTasaDelDia";

type Props = {
  moneda: string;
  onMoneda: (m: "DOP" | "USD") => void;
  /** Texto del campo: pesos por US$1. */
  tasa: string;
  onTasa: (t: string) => void;
  error?: string;
  disabled?: boolean;
  /** Prefijo único de los id, por si hay dos formularios montados. */
  idBase?: string;
};

/** Tasa escrita como número positivo, o `null` si no es válida. */
export const tasaValida = (t: string): number | null => {
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** "≈ RD$1,234.50" para un monto en dólares; nada si la moneda es pesos o falta la tasa. */
export function enPesos(
  monto: number,
  moneda: string,
  tasa: string,
): string | null {
  const t = tasaValida(tasa);
  if (moneda !== "USD" || !t) return null;
  return `≈ ${new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: "DOP",
  }).format(monto * t)}`;
}

/** Línea compacta con el equivalente en pesos bajo un total. */
export function EnPesos({
  monto,
  moneda,
  tasa,
}: {
  monto: number;
  moneda: string;
  tasa: string;
}) {
  const texto = enPesos(monto, moneda, tasa);
  if (!texto) return null;
  return <p className="text-right text-xs text-ink-2 tabular">{texto}</p>;
}

/** Selector RD$ / US$ y, en dólares, la tasa con la que se lleva a pesos. */
export function MonedaDocumento({
  moneda,
  onMoneda,
  tasa,
  onTasa,
  error,
  disabled,
  idBase = "doc",
}: Props) {
  const esUsd = moneda === "USD";
  const { tasa: delDia, cargando } = useTasaDelDia(esUsd);

  // En US$ la tasa es siempre la de venta del día: no se edita y reemplaza
  // cualquier otra (también la que traiga un documento guardado). Si no se
  // pudo consultar, queda vacía y el formulario no deja guardar.
  useEffect(() => {
    if (!esUsd || cargando) return;
    const hoy = delDia ? String(delDia.venta) : "";
    if (tasa !== hoy) onTasa(hoy);
  }, [esUsd, cargando, tasa, delDia, onTasa]);

  return (
    <>
      <div>
        <label
          htmlFor={`${idBase}-moneda`}
          className="block text-sm font-medium text-ink-2 mb-1.5"
        >
          Moneda
        </label>
        <NativeSelect
          id={`${idBase}-moneda`}
          value={esUsd ? "USD" : "DOP"}
          onChange={(e) => onMoneda(e.target.value as "DOP" | "USD")}
          disabled={disabled}
        >
          <option value="DOP">Pesos (RD$)</option>
          <option value="USD">Dólares (US$)</option>
        </NativeSelect>
      </div>

      {esUsd && (
        <div>
          <label
            htmlFor={`${idBase}-tasa`}
            className="block text-sm font-medium text-ink-2 mb-1.5"
          >
            Tasa (RD$ por US$1)
          </label>
          <Input
            id={`${idBase}-tasa`}
            numeric
            inputMode="decimal"
            value={tasa}
            readOnly
            disabled
            placeholder={cargando ? "Cargando tasa…" : "Sin tasa"}
            state={error ? "error" : "idle"}
            aria-describedby={`${idBase}-tasa-ayuda`}
          />
          <FieldError>{error}</FieldError>
          <p
            id={`${idBase}-tasa-ayuda`}
            className={`mt-1 text-xs ${
              !cargando && (!delDia || delDia.fuente === "fija")
                ? "text-warning"
                : "text-ink-2"
            }`}
          >
            {cargando
              ? "Cargando tasa…"
              : !delDia
                ? "No se pudo consultar la tasa del día. Intenta de nuevo más tarde."
                : delDia.fuente === "fija"
                  ? "Tasa fija del sistema: no se pudo leer la del Banco Central."
                  : etiquetaTasa(delDia)}
          </p>
        </div>
      )}
    </>
  );
}
