import { ShieldCheck, Gamepad2, Link2, LockKeyhole } from "lucide-react";
import { StravaActivityPanel } from "@/components/integrations/StravaActivityPanel";

export function PlatformConnectionsPanel() {
  return (
    <div className="space-y-4">
      <section className="glass space-y-2 rounded-2xl p-4">
        <div className="flex items-center gap-2"><Link2 className="h-4 w-4 text-primary" /><h2 className="font-semibold">Cuentas externas</h2></div>
        <p className="text-sm text-muted-foreground">Cada integración se autoriza de forma independiente y queda asociada únicamente al usuario que inició sesión en POS.</p>
        <p className="text-xs text-muted-foreground">Steam se conecta desde Videojuegos. Strava se conecta aquí para alimentar tu actividad física.</p>
      </section>

      <StravaActivityPanel />

      <div className="grid gap-3 md:grid-cols-2">
        <section className="glass space-y-2 rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <Gamepad2 className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">PlayStation Network</h3>
          </div>
          <p className="text-sm text-muted-foreground">Pendiente de una vía de acceso estable. Sony no ofrece una API pública para consultar trofeos de terceros; las bibliotecas comunitarias dependen de servicios internos no oficiales.</p>
          <p className="flex items-center gap-2 text-xs text-muted-foreground"><LockKeyhole className="h-3.5 w-3.5" /> POS no te pedirá tu contraseña PSN ni almacenará tokens de sesión de Sony.</p>
          <p className="text-xs text-muted-foreground">Por ahora consulta tus trofeos desde PlayStation App o PSNProfiles y conserva el registro manual en Ocio.</p>
        </section>
        <section className="glass space-y-2 rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">Nintendo</h3>
          </div>
          <p className="text-sm text-muted-foreground">Pendiente de una integración fiable. Nintendo no ofrece una API pública documentada para importar automáticamente historial de juego y actividad de Switch.</p>
          <p className="text-xs text-muted-foreground">No utilizaremos endpoints privados ni te pediremos credenciales de Nintendo para simular una conexión.</p>
        </section>
      </div>
    </div>
  );
}
