import { useState } from "react";
import type { SteamGame } from "@/components/learning/SteamLibraryPanel";
import { createFileRoute } from "@tanstack/react-router";
import { Clapperboard, Gamepad2, Tv, Brain, Plug } from "lucide-react";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { HelpTip } from "@/components/common/HelpTip";
import { MoviesLibrary } from "@/components/learning/MoviesLibrary";
import { ChessDashboard, VideoGamesLibrary } from "./aprendizaje";
import { SteamLibraryPanel } from "@/components/learning/SteamLibraryPanel";
import { PlatformConnectionsPanel } from "@/components/integrations/PlatformConnectionsPanel";

export const Route = createFileRoute("/_authenticated/ocio")({ component: OcioPage });

type OcioTab = "movies" | "series" | "games" | "chess" | "connections";

function OcioPage() {
  const [tab, setTab] = useState<OcioTab>(() => {
    if (typeof window === "undefined") return "games";
    const requested = new URLSearchParams(window.location.search).get("tab");
    return ["movies", "series", "games", "chess", "connections"].includes(requested ?? "")
      ? requested as OcioTab
      : "games";
  });
  const [steamGames, setSteamGames] = useState<SteamGame[]>([]);
  const tabs = [
    { key: "games" as const, label: "Videojuegos", icon: Gamepad2 },
    { key: "movies" as const, label: "Películas", icon: Clapperboard },
    { key: "series" as const, label: "Series", icon: Tv },
    { key: "chess" as const, label: "Ajedrez", icon: Brain },
    { key: "connections" as const, label: "Conexiones", icon: Plug },
  ];
  return (
    <div className="space-y-5 pb-24">
      <GlobalDateHeader />
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">Ocio <HelpTip helpKey="learning" /></h1>
        <p className="text-sm text-muted-foreground">Películas, series, videojuegos y ajedrez: disfruta, juega y registra tu tiempo.</p>
      </header>
      <div className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/30 p-1 sm:grid-cols-5">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              const url = new URL(window.location.href);
              url.searchParams.set("tab", key);
              window.history.replaceState(window.history.state, "", url.toString());
            }}
            aria-pressed={tab === key}
            className={"flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-sm font-medium transition " + (tab === key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            <Icon className="h-4 w-4" /><span>{label}</span>
          </button>
        ))}
      </div>
      {tab === "movies"
        ? <MoviesLibrary initialKind="movie" />
        : tab === "series"
          ? <MoviesLibrary initialKind="series" />
          : tab === "games"
            ? <><SteamLibraryPanel onLibraryLoaded={setSteamGames} /><VideoGamesLibrary steamGames={steamGames} /></>
            : tab === "chess"
              ? <ChessDashboard />
              : <PlatformConnectionsPanel />}
    </div>
  );
}
