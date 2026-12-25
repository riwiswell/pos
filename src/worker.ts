import baseWorker from "./server";
import { handlePlatformIntegrations } from "./lib/platform-integrations";

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const integrationResponse = await handlePlatformIntegrations(request, env);
    if (integrationResponse) return integrationResponse;
    return baseWorker.fetch(request, env, ctx);
  },
  async scheduled(controller: unknown, env: unknown, ctx: unknown) {
    return baseWorker.scheduled(controller, env, ctx as never);
  },
};
