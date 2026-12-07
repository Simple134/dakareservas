"use client";
import { ArrowLeft, Upload, Plus, X, FileCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useEffect, useMemo, DragEvent } from "react";

import { DivisionPayload, Beneficiary } from "@/src/types/erp";
import AddBeneficiaryModal from "@/src/components/AddBeneficiaryModal";
import { useErp } from "@/src/context/ErpContext";
import { TipoProyectoSelector } from "@/src/components/project/TipoProyectoSelector";
import type { TipoProyecto } from "@/src/lib/proyectos/tipo";
import { ClientePicker } from "@/src/components/project/ClientePicker";
import { PresupuestoEditor } from "@/src/components/project/PresupuestoEditor";
import {
  descargarPlantillaPresupuesto,
  importarPresupuesto,
} from "@/src/lib/presupuesto/client";
import {
  calcularPresupuesto,
  categoriasDesdePresupuesto,
} from "@/src/lib/presupuesto/calculo";
import type { Presupuesto } from "@/src/types/presupuesto";
import {
  ProyectoCreado,
  ProyectoCreadoModal,
} from "@/src/components/project/ProyectoCreadoModal";

interface BudgetCategory {
  id: string;
  name: string;
  percentage: number;
  amount: number;
}

const CreateProject = () => {
  const router = useRouter();
  const { refreshDivisions } = useErp();
  const [loading, setLoading] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [creado, setCreado] = useState<ProyectoCreado | null>(null);
  const [clients, setClients] = useState<Beneficiary[]>([]);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);

  const fetchClients = async () => {
    try {
      const response = await fetch(
        "/api/erp/beneficiaries?withContacts=true&withTaxData=false",
      );
      if (response.ok) {
        const data = await response.json();
        setClients(Array.isArray(data) ? data : data.items || []);
      }
    } catch (error) {
      console.error("Error loading clients:", error);
    }
  };

  useEffect(() => {
    fetchClients();
  }, []);

  const [tipoProyecto, setTipoProyecto] = useState<TipoProyecto>("obra");
  const [projectName, setProjectName] = useState("");
  const [client, setClient] = useState("");
  const [location, setLocation] = useState("");
  const [initialStatus, setInitialStatus] = useState("Planificación");
  const [projectType, setProjectType] = useState("Residencial");
  const [permissionCategory, setPermissionCategory] = useState("Mayor");

  const [totalBudget, setTotalBudget] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [budgetDocument, setBudgetDocument] = useState<File | null>(null);

  const [budgetCategories, setBudgetCategories] = useState<BudgetCategory[]>([
    { id: "1", name: "Materiales", percentage: 0, amount: 0 },
    { id: "2", name: "Mano de Obra", percentage: 0, amount: 0 },
    { id: "3", name: "Equipos", percentage: 0, amount: 0 },
    { id: "4", name: "Subcontratos", percentage: 0, amount: 0 },
    { id: "5", name: "Otros Gastos", percentage: 0, amount: 0 },
  ]);

  const [projectDescription, setProjectDescription] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  const [presupuesto, setPresupuesto] = useState<Presupuesto | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const calculo = useMemo(
    () => (presupuesto ? calcularPresupuesto(presupuesto) : null),
    [presupuesto],
  );

  // Con presupuesto importado, el total del proyecto es el total general.
  useEffect(() => {
    if (calculo)
      setTotalBudget(
        calculo.total.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      );
  }, [calculo]);

  const cargarArchivo = async (file: File) => {
    setBudgetDocument(file);
    setPresupuesto(null);
    setAvisos([]);
    setErrorArchivo(null);
    if (!/\.(xlsx|xls|csv|txt)$/i.test(file.name)) return;
    setLeyendo(true);
    try {
      const r = await importarPresupuesto(file);
      setPresupuesto(r.presupuesto);
      setAvisos(r.avisos);
    } catch (error) {
      setErrorArchivo(
        error instanceof Error ? error.message : "No se pudo leer el archivo",
      );
    } finally {
      setLeyendo(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await cargarArchivo(e.target.files[0]);
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];

      // Check file type
      const validTypes = [".pdf", ".xlsx", ".xls", ".doc", ".docx", ".csv"];
      const isValid = validTypes.some((type) =>
        file.name.toLowerCase().endsWith(type),
      );

      if (isValid) {
        await cargarArchivo(file);
      } else {
        setErrorArchivo(
          "Tipo de archivo no válido. Suba PDF, Excel, Word o CSV.",
        );
      }
    }
  };

  const updateCategoryPercentage = (id: string, percentage: number) => {
    const budget = parseFloat(totalBudget.replace(/,/g, "")) || 0;
    setBudgetCategories((prev) =>
      prev.map((cat) =>
        cat.id === id
          ? { ...cat, percentage, amount: (budget * percentage) / 100 }
          : cat,
      ),
    );
  };

  const updateCategoryAmount = (id: string, amount: number) => {
    const budget = parseFloat(totalBudget.replace(/,/g, "")) || 0;
    setBudgetCategories((prev) =>
      prev.map((cat) =>
        cat.id === id
          ? {
              ...cat,
              amount,
              percentage: budget > 0 ? (amount / budget) * 100 : 0,
            }
          : cat,
      ),
    );
  };

  const addCategory = () => {
    const newCategory: BudgetCategory = {
      id: Date.now().toString(),
      name: "Nueva Categoría",
      percentage: 0,
      amount: 0,
    };
    setBudgetCategories([...budgetCategories, newCategory]);
  };

  const removeCategory = (id: string) => {
    setBudgetCategories((prev) => prev.filter((cat) => cat.id !== id));
  };

  const totalPercentage = budgetCategories.reduce(
    (sum, cat) => sum + cat.percentage,
    0,
  );

  const handleCreateProject = async () => {
    if (loading) return;
    setIntento(true);
    if (!projectName || !client || !totalBudget) {
      setErrorForm("Complete los campos obligatorios (*).");
      return;
    }

    setErrorForm(null);
    setLoading(true);

    try {
      const payload: DivisionPayload = {
        name: projectName,
        type: "PROJECT",
        subDivisionOf: 183,
        metadata: {
          tipoProyecto,
          client,
          location,
          status: initialStatus,
          projectType,
          permissionCategory,
          budget: calculo
            ? calculo.total
            : parseFloat(totalBudget.replace(/,/g, "")) || 0,
          startDate,
          endDate,
          description: projectDescription,
          budgetCategories: presupuesto
            ? categoriasDesdePresupuesto(presupuesto, calculo ?? undefined)
            : budgetCategories,
          ...(presupuesto ? { presupuesto } : {}),
          budgetFileName: budgetDocument?.name,
        },
      };

      const response = await fetch("/api/erp/divisions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || `Error del servidor (${response.status})`,
        );
      }

      const division = await response.json().catch(() => null);

      /* Un proyecto de locales usa su propio id de división como `unique_id`:
       * las filas de app_data (locales, reservas, pagos) cuelgan de ese número. */
      let aviso: string | undefined;
      if (tipoProyecto === "locales") {
        const unique_id = division?.id;
        const vinculado =
          unique_id !== undefined &&
          (await fetch("/api/erp/divisions", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: unique_id,
              metadata: { ...payload.metadata, unique_id },
            }),
          })
            .then((r) => r.ok)
            .catch(() => false));
        if (!vinculado)
          aviso =
            "El proyecto se creó, pero no se pudo vincular a sus locales. Edítalo y guarda de nuevo para reintentar.";
      }

      await refreshDivisions();
      setCreado({
        id: division?.id ?? undefined,
        nombre: projectName,
        cliente: client,
        total: payload.metadata?.budget as number,
        aviso,
        ...(presupuesto
          ? {
              partidas: presupuesto.zonas.reduce(
                (n, z) => n + z.partidas.length,
                0,
              ),
              zonas: presupuesto.zonas.length,
            }
          : {}),
      });
    } catch (error) {
      console.error("Error creating project:", error);
      setErrorForm(
        error instanceof Error
          ? error.message
          : "Error al crear el proyecto. Intente nuevamente.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center gap-4 mb-6">
          <button
            onClick={() => router.back()}
            className="flex items-center gap-2 text-ink-2 hover:text-ink transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
            <span className="text-sm">Volver</span>
          </button>
        </div>

        <div>
          <h1 className="text-3xl font-bold text-ink">Crear Nuevo Proyecto</h1>
          <p className="text-sm text-ink-2 mt-1">
            Complete la información básica del proyecto
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-paper border border-rule rounded-lg p-6">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-semibold text-ink">
                Información del Proyecto
              </h2>
            </div>

            <div className="space-y-4">
              <TipoProyectoSelector
                value={tipoProyecto}
                onChange={setTipoProyecto}
              />

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Nombre del Proyecto *
                </label>
                <input
                  type="text"
                  placeholder="Ej: Casa Familiar Los Jardines"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  aria-invalid={intento && !projectName}
                  className={`w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent ${
                    intento && !projectName
                      ? "border-danger"
                      : "border-rule-strong"
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-ink">
                    Cliente *
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsClientModalOpen(true)}
                    className="text-xs text-info hover:text-info font-medium flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    Añadir nuevo Cliente
                  </button>
                </div>
                <ClientePicker
                  clientes={clients}
                  value={client}
                  onChange={setClient}
                  onCrearNuevo={() => setIsClientModalOpen(true)}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Ubicación
                </label>
                <input
                  type="text"
                  placeholder="Santiago, República Dominicana"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Estado Inicial
                </label>
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                >
                  <option value="Planificación">Planificación</option>
                  <option value="Ejecución">Ejecución</option>
                  <option value="Completado">Completado</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Tipo de Proyecto
                </label>
                <select
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                >
                  <option value="Residencial">Residencial</option>
                  <option value="Comercial">Comercial</option>
                  <option value="Industrial">Industrial</option>
                  <option value="Infraestructura">Infraestructura</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Categoría de Permisología
                </label>
                <select
                  value={permissionCategory}
                  onChange={(e) => setPermissionCategory(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                >
                  <option value="Mayor">Mayor</option>
                  <option value="Menor">Menor</option>
                  <option value="Especial">Especial</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-paper border border-rule rounded-lg p-6">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-semibold text-ink">
                Presupuesto y Cronograma
              </h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Presupuesto Total (RD$) *
                </label>
                <input
                  type="text"
                  placeholder="2,500,000"
                  value={totalBudget}
                  readOnly={!!presupuesto}
                  onChange={(e) => {
                    let val = e.target.value.replace(/[^\d.]/g, "");
                    const parts = val.split(".");
                    if (parts.length > 2)
                      val = parts[0] + "." + parts.slice(1).join("");
                    if (val) {
                      const parts = val.split(".");
                      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
                      val = parts.join(".");
                    }
                    setTotalBudget(val);
                  }}
                  aria-invalid={intento && !totalBudget}
                  className={`w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent ${
                    intento && !totalBudget
                      ? "border-danger"
                      : "border-rule-strong"
                  }`}
                />
              </div>

              {presupuesto && (
                <p className="text-xs text-ink-2">
                  Es el total general del presupuesto importado.
                </p>
              )}

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Fecha de Inicio
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Fecha de Finalización
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-4 py-2 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-paper border border-rule rounded-lg p-6">
          <div className="flex items-center gap-2 mb-4">
            <h2 className="text-lg font-semibold text-ink">
              Documento de Presupuesto
            </h2>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-2">
              Subir Documento de Presupuesto
            </label>
            <div
              className={`relative border-2 border-dashed rounded-xl p-10 text-center transition-all duration-300 cursor-pointer ${
                isDragging
                  ? "border-ink bg-gradient-to-br from-paper-2 to-paper-3 scale-[1.02] shadow-lg"
                  : budgetDocument
                    ? "border-success bg-success-soft shadow-md"
                    : "border-rule-strong hover:border-info hover:bg-paper-2"
              } has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-info`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <input
                type="file"
                id="budget-file"
                accept=".pdf,.xlsx,.xls,.doc,.docx,.csv,.txt"
                onChange={handleFileUpload}
                aria-label="Subir documento de presupuesto"
                className="sr-only"
              />
              <label htmlFor="budget-file" className="cursor-pointer block">
                {budgetDocument ? (
                  // File uploaded state
                  <div className="space-y-3 animate-fade-in">
                    <div className="relative inline-block">
                      <FileCheck className="w-12 h-12 text-success mx-auto animate-bounce" />
                      <div className="absolute -top-1 -right-1 w-4 h-4 bg-success rounded-full flex items-center justify-center">
                        <span className="text-white text-xs font-bold">✓</span>
                      </div>
                    </div>
                    <div>
                      <p className="text-lg font-semibold text-success mb-1">
                        ¡Archivo cargado exitosamente!
                      </p>
                      <p className="text-sm text-ink-2 font-medium bg-paper px-4 py-2 rounded-lg inline-block shadow-sm">
                        📄 {budgetDocument.name}
                      </p>
                      {leyendo && (
                        <p className="text-xs text-ink-2 mt-2">
                          Leyendo el presupuesto…
                        </p>
                      )}
                      {presupuesto && (
                        <p className="text-xs text-success mt-2 font-medium">
                          Partidas importadas del archivo
                        </p>
                      )}
                    </div>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        setBudgetDocument(null);
                        setPresupuesto(null);
                        setAvisos([]);
                        setErrorArchivo(null);
                      }}
                      className="mt-2 text-sm text-ink-2 hover:text-danger underline transition-colors"
                    >
                      Cambiar archivo
                    </button>
                  </div>
                ) : isDragging ? (
                  // Dragging state
                  <div className="space-y-3 animate-pulse">
                    <Upload className="w-12 h-12 text-ink mx-auto animate-bounce" />
                    <div>
                      <p className="text-lg font-bold text-ink">
                        ¡Suelta el archivo aquí! 🎯
                      </p>
                      <p className="text-sm text-ink-2 mt-1">
                        Archivo listo para cargar
                      </p>
                    </div>
                  </div>
                ) : (
                  // Default state
                  <div className="space-y-3">
                    <div className="relative inline-block">
                      <Upload className="w-12 h-12 text-ink-3 mx-auto transition-transform hover:scale-110" />
                      <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-ink rounded-full flex items-center justify-center">
                        <Plus className="w-4 h-4 text-white" />
                      </div>
                    </div>
                    <div>
                      <p className="text-base font-semibold text-ink-2">
                        Haga clic para subir o arrastre el archivo aquí
                      </p>
                      <p className="text-sm text-ink-3 mt-1">
                        Excel (.xlsx) o CSV con partidas; PDF y Word se adjuntan
                        sin leer (máx. 10MB)
                      </p>
                    </div>
                  </div>
                )}
              </label>
            </div>
            <div className="mt-3 flex items-center justify-center gap-2 text-sm">
              <span className="text-ink-2">¿No tienes un formato?</span>
              <button
                type="button"
                onClick={descargarPlantillaPresupuesto}
                className="text-ink hover:text-ink font-medium underline"
              >
                Descargar plantilla CSV de presupuesto
              </button>
            </div>
          </div>
        </div>

        {errorArchivo && (
          <p
            role="alert"
            className="rounded-lg border border-rule bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            {errorArchivo}
          </p>
        )}

        {presupuesto && (
          <div className="bg-paper border border-rule rounded-lg p-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">
              Partidas del presupuesto
            </h2>
            {avisos.length > 0 && (
              <ul className="list-disc space-y-1 rounded-lg bg-warning-soft px-8 py-3 text-sm text-ink">
                {avisos.map((aviso) => (
                  <li key={aviso}>{aviso}</li>
                ))}
              </ul>
            )}
            <PresupuestoEditor value={presupuesto} onChange={setPresupuesto} />
          </div>
        )}

        {!presupuesto && (
          <div className="bg-paper border border-rule rounded-lg p-6">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-semibold text-ink">
                Distribución del Presupuesto por Categorías
              </h2>
            </div>
            <p className="text-sm text-ink-2 mb-4">
              Asigne el consumo del presupuesto por categorías (Total:{" "}
              {totalPercentage.toFixed(1)}%)
            </p>

            <div className="space-y-3">
              <div className="grid grid-cols-12 gap-2 text-xs font-semibold text-ink-2 pb-2 border-b">
                <div className="col-span-4">Categoría</div>
                <div className="col-span-3 text-center">%</div>
                <div className="col-span-4 text-center">RD$</div>
                <div className="col-span-1"></div>
              </div>

              {budgetCategories.map((category) => (
                <div
                  key={category.id}
                  className="grid grid-cols-12 gap-2 items-center"
                >
                  <div className="col-span-4">
                    <input
                      type="text"
                      value={category.name}
                      onChange={(e) =>
                        setBudgetCategories((prev) =>
                          prev.map((cat) =>
                            cat.id === category.id
                              ? { ...cat, name: e.target.value }
                              : cat,
                          ),
                        )
                      }
                      className="w-full px-3 py-2 border border-rule-strong rounded-lg text-sm focus:ring-2 focus:ring-ink focus:border-transparent"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      value={category.percentage || ""}
                      onChange={(e) =>
                        updateCategoryPercentage(
                          category.id,
                          parseFloat(e.target.value) || 0,
                        )
                      }
                      placeholder="0"
                      className="w-full px-3 py-2 border border-rule-strong rounded-lg text-sm text-center focus:ring-2 focus:ring-ink focus:border-transparent"
                    />
                  </div>
                  <div className="col-span-4">
                    <input
                      type="number"
                      value={category.amount || ""}
                      onChange={(e) =>
                        updateCategoryAmount(
                          category.id,
                          parseFloat(e.target.value) || 0,
                        )
                      }
                      placeholder="0"
                      className="w-full px-3 py-2 border border-rule-strong rounded-lg text-sm text-center focus:ring-2 focus:ring-ink focus:border-transparent"
                    />
                  </div>
                  <div className="col-span-1 flex justify-center">
                    <button
                      onClick={() => removeCategory(category.id)}
                      className="text-ink-3 hover:text-danger transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              <button
                onClick={addCategory}
                className="w-full py-2 border border-dashed border-rule-strong rounded-lg text-sm text-ink-2 hover:border-ink hover:text-ink transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Agregar Categoría
              </button>
            </div>
          </div>
        )}

        <div className="bg-paper border border-rule rounded-lg p-6">
          <h2 className="text-lg font-semibold text-ink mb-4">
            Descripción del Proyecto
          </h2>
          <textarea
            value={projectDescription}
            onChange={(e) => setProjectDescription(e.target.value)}
            placeholder="Descripción detallada del proyecto, alcance, especificaciones técnicas..."
            rows={6}
            className="w-full px-4 py-3 border border-rule-strong rounded-lg focus:ring-2 focus:ring-ink focus:border-transparent resize-none"
          />
        </div>

        {errorForm && (
          <p
            role="alert"
            className="rounded-lg border border-rule bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            {errorForm}
          </p>
        )}

        <div className="flex justify-end gap-3 pt-4">
          <button
            onClick={() => router.back()}
            className="px-6 py-2 border border-rule-strong rounded-lg text-ink-2 hover:bg-paper-2 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={handleCreateProject}
            className="px-6 py-2 bg-ink text-white rounded-lg hover:bg-ink transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={loading}
          >
            <span>{loading ? "⏳" : "📋"}</span>
            {loading ? "Creando..." : "Crear Proyecto"}
          </button>
        </div>
      </div>

      <ProyectoCreadoModal
        proyecto={creado}
        onIr={() =>
          router.push(
            creado?.id !== undefined
              ? `/admin/projects/${creado.id}`
              : "/admin",
          )
        }
        onCrearOtro={() => window.location.reload()}
      />

      <AddBeneficiaryModal
        isOpen={isClientModalOpen}
        onClose={() => setIsClientModalOpen(false)}
        onSuccess={(nombre) => {
          fetchClients();
          if (nombre) setClient(nombre);
        }}
      />
    </div>
  );
};

export default CreateProject;
