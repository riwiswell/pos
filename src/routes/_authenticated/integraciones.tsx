import { IntegrationsPage } from "@/components/integrations/IntegrationsPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/integraciones")({
  component: IntegrationsPage,
});
