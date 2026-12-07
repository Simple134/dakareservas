"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";

export interface ProyectoCreado {
  /** Sin id (la respuesta no lo trajo) el destino es el panel. */
  id?: string | number;
  nombre: string;
  cliente: string;
  /** Total general del presupuesto importado o el total ingresado. */
  total: number;
  partidas?: number;
  zonas?: number;
  /** Algo salió a medias: se muestra y se detiene la redirección automática. */
  aviso?: string;
}

interface Props {
  proyecto: ProyectoCreado | null;
  onIr: () => void;
  onCrearOtro: () => void;
}

const ESPERA_MS = 4000;
const TICK_MS = 100;
const EASE = [0.22, 1, 0.36, 1] as const;

const rd = (n: number) =>
  `RD$ ${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function ProyectoCreadoModal({ proyecto, onIr, onCrearOtro }: Props) {
  const reducido = useReducedMotion();
  const [transcurrido, setTranscurrido] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [cancelado, setCancelado] = useState(false);
  const irRef = useRef(onIr);
  useEffect(() => {
    irRef.current = onIr;
  });

  const activo = !!proyecto && !pausado && !cancelado && !proyecto.aviso;

  useEffect(() => {
    if (!activo) return;
    const t = setInterval(() => setTranscurrido((v) => v + TICK_MS), TICK_MS);
    return () => clearInterval(t);
  }, [activo]);

  const termino = !!proyecto && !cancelado && transcurrido >= ESPERA_MS;
  useEffect(() => {
    if (termino) irRef.current();
  }, [termino]);

  if (!proyecto) return null;

  const segundos = Math.max(0, Math.ceil((ESPERA_MS - transcurrido) / 1000));
  const progreso = reducido
    ? (ESPERA_MS - segundos * 1000) / ESPERA_MS
    : Math.min(1, transcurrido / ESPERA_MS);
  const conPartidas = proyecto.partidas !== undefined;
  const hayProyecto = proyecto.id !== undefined;

  const crearOtro = () => {
    setCancelado(true);
    onCrearOtro();
  };

  const entra = (delay: number) =>
    reducido
      ? { initial: false as const }
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.35, delay, ease: EASE },
        };

  return (
    // Cerrar (Escape o X) lleva al proyecto: el formulario ya se envió.
    <Dialog
      open
      onOpenChange={(abierto) => {
        if (!abierto) {
          setCancelado(true);
          irRef.current();
        }
      }}
    >
      <DialogContent
        className="max-w-md overflow-hidden p-0"
        onPointerEnter={() => setPausado(true)}
        onPointerLeave={() => setPausado(false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") setCancelado(true);
        }}
      >
        <motion.div
          initial={reducido ? false : { opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
        >
          <div className="flex flex-col items-center px-6 pb-5 pt-8 text-center">
            <motion.div
              className="flex h-16 w-16 items-center justify-center rounded-full bg-success-soft text-success"
              initial={reducido ? false : { scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, delay: 0.1, ease: EASE }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-8 w-8"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <motion.path
                  d="M5 12.5l4.5 4.5L19 7.5"
                  initial={reducido ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.4, delay: 0.35, ease: EASE }}
                />
              </svg>
            </motion.div>

            <motion.div className="mt-4 space-y-1" {...entra(0.4)}>
              <DialogTitle className="text-xl">Proyecto creado</DialogTitle>
              <DialogDescription className="font-medium text-ink">
                {proyecto.nombre}
              </DialogDescription>
            </motion.div>

            <motion.dl
              className="mt-5 w-full divide-y divide-rule rounded-lg border border-rule bg-paper-2 text-left text-sm"
              {...entra(0.5)}
            >
              <div className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-ink-2">Cliente</dt>
                <dd className="text-right font-medium text-ink">
                  {proyecto.cliente}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-ink-2">
                  {conPartidas ? "Total general" : "Presupuesto total"}
                </dt>
                <dd className="font-medium tabular-nums text-ink">
                  {rd(proyecto.total)}
                </dd>
              </div>
              {conPartidas && (
                <div className="flex justify-between gap-4 px-4 py-2.5">
                  <dt className="text-ink-2">Presupuesto importado</dt>
                  <dd className="font-medium text-ink">
                    {proyecto.partidas}{" "}
                    {proyecto.partidas === 1 ? "partida" : "partidas"} en{" "}
                    {proyecto.zonas} {proyecto.zonas === 1 ? "zona" : "zonas"}
                  </dd>
                </div>
              )}
            </motion.dl>

            {proyecto.aviso && (
              <p
                role="alert"
                className="mt-4 w-full rounded-lg border border-warning/40 bg-warning-soft px-4 py-2.5 text-left text-[0.8125rem] text-ink"
              >
                {proyecto.aviso}
              </p>
            )}

            <motion.div
              className="mt-5 flex w-full flex-col gap-2 sm:flex-row-reverse"
              {...entra(0.6)}
            >
              <button
                type="button"
                onClick={onIr}
                className="flex-1 rounded-lg bg-gold px-4 py-2 text-sm font-medium text-gold-ink transition-colors hover:bg-gold-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                {hayProyecto ? "Ir al proyecto" : "Ir al panel"}
              </button>
              <button
                type="button"
                onClick={crearOtro}
                className="flex-1 rounded-lg border border-rule-strong px-4 py-2 text-sm text-ink-2 transition-colors hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                Crear otro proyecto
              </button>
            </motion.div>
          </div>

          <div className="px-6 pb-4 text-center">
            {cancelado || proyecto.aviso ? null : (
              <p className="text-xs text-ink-3" aria-live="off">
                {hayProyecto
                  ? `Te llevamos al proyecto en ${segundos} s`
                  : `Te llevamos al panel en ${segundos} s`}
              </p>
            )}
          </div>
          <div className="h-1 bg-paper-3" aria-hidden="true">
            <div
              className="h-full origin-left bg-gold"
              style={{ transform: `scaleX(${cancelado ? 0 : progreso})` }}
            />
          </div>
        </motion.div>
      </DialogContent>
    </Dialog>
  );
}
