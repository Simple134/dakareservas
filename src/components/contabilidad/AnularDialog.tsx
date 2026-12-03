"use client";

import { useState } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Button } from "@/src/components/ui/button";
import { Textarea } from "@/src/components/ui/textarea";
import { voidJournalEntry } from "@/src/lib/accounting/client";
import type { JournalEntry } from "@/src/types/accounting";
import { Field, FormError, mensaje } from "./shared";

export function AnularDialog({
  entry,
  onClose,
  onDone,
}: {
  entry: JournalEntry | null;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog open={entry !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        {entry && (
          <AnularForm
            key={entry.id}
            entry={entry}
            onClose={onClose}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AnularForm({
  entry,
  onClose,
  onDone,
}: {
  entry: JournalEntry;
  onClose: () => void;
  onDone: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const anular = async () => {
    setTrabajando(true);
    setError(null);
    try {
      await voidJournalEntry(entry.id, motivo.trim());
      onDone();
      onClose();
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Anular asiento {entry.id}</DialogTitle>
        <DialogDescription>
          «{entry.concept}» dejará de afectar los saldos. Esta acción no se
          puede deshacer.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <Field label="Motivo" htmlFor="an-motivo" required>
          <Textarea
            id="an-motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
          />
        </Field>
        <FormError message={error} />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          variant="destructiveSolid"
          disabled={motivo.trim() === ""}
          loading={trabajando}
          onClick={anular}
        >
          Anular asiento
        </Button>
      </DialogFooter>
    </>
  );
}
