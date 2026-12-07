import type { TipoProyecto } from "@/src/lib/proyectos/tipo";

interface TipoProyectoSelectorProps {
  value: TipoProyecto;
  onChange: (valor: TipoProyecto) => void;
}

/** Marcada = "locales"; sin marcar = "obra". El tipo decide qué pestañas y flujos tiene el proyecto. */
export function TipoProyectoSelector({
  value,
  onChange,
}: TipoProyectoSelectorProps) {
  return (
    <label className="flex items-start gap-2.5">
      <input
        type="checkbox"
        checked={value === "locales"}
        onChange={(e) => onChange(e.target.checked ? "locales" : "obra")}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-gold-strong)]"
      />
      <span>
        <span className="block text-sm font-medium text-ink">
          Plaza
        </span>
      </span>
    </label>
  );
}
