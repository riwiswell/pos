import { createFileRoute } from "@tanstack/react-router";

import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { SportActivitiesPanel } from "@/components/life/SportActivitiesPanel";

function SportsPage() {
  return (
    <main className="space-y-5 pb-24">
      <GlobalDateHeader />
      <SportActivitiesPanel />
    </main>
  );
}

export const Route = createFileRoute("/_authenticated/deportes")({
  component: SportsPage,
});
