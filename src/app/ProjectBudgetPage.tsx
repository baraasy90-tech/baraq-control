import { ProjectQueryState } from "@/components/ProjectQueryState";
import { useParams } from "react-router-dom";
import { useProject } from "@/features/projects/api/useProject";
import { BudgetScreen } from "@/features/budget/BudgetScreen";
import { ProjectShareCard } from "@/features/projects/ProjectShareCard";

export function ProjectBudgetPage() {
  const { id } = useParams<{ id: string }>();
  const projectQuery = useProject(id);

  if (projectQuery.isError || projectQuery.isPending || !projectQuery.data) {
    return <ProjectQueryState query={projectQuery} />;
  }

  return (
    <>
      <div className="max-w-6xl mx-auto px-4 pt-4">
        <ProjectShareCard project={projectQuery.data} />
      </div>
      <BudgetScreen project={projectQuery.data} />
    </>
  );
}
