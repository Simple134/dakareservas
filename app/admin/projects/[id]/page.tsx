import { notFound } from "next/navigation";
import { ProjectContent } from "./ProjectContent";
import { getDivisionById } from "@/src/lib/erp";

// Server Component - Obtiene los datos del proyecto
async function getDivisionData(projectId: string) {
  try {
    const id = parseInt(projectId);
    if (isNaN(id)) {
      return null;
    }

    const data = await getDivisionById(id);
    console.log(data, "data");
    return Array.isArray(data) ? data[0] : data;
  } catch (error) {
    console.error("Error fetching division:", error);
    return null;
  }
}

export default async function ProjectOverview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const { id: projectId } = await params;
  const { section } = await searchParams;

  const division = await getDivisionData(projectId);
  if (!division) {
    notFound();
  }

  return (
    <ProjectContent
      initialDivision={division}
      projectId={projectId}
      seccionInicial={section}
    />
  );
}
