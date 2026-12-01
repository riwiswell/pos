import { useState } from "react";
import type { SteamGame } from "@/components/learning/SteamLibraryPanel";
import { createFileRoute } from "@tanstack/react-router";
import { Clapperboard, Gamepad2, Tv, Brain } from "lucide-react";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { HelpTip } from "@/components/common/HelpTip";
import { MoviesLibrary } from "@/components/learning/MoviesLibrary";
import { ChessDashboard, VideoGamesLibrary } from "./aprendizaje";
import { SteamLibraryPanel } from "@/components/learning/SteamLibraryPanel";

export const Route = createFileRoute("/_authenticated/ocio")({ component: OcioPage });

function OcioPage() {
  const [tab, setTab] = useState<"movies" | "series" | "games" | "chess">("movies");
  const [steamGames, setSteamGames] = useState<SteamGame[]>([]);
  const tabs = [
    { key: "movies" as const, label: "Películas", icon: Clapperboard },
    { key: "series" as const, label: "Series", icon: Tv },
    { key: "games" as const, label: "Videojuegos", icon: Gamepad2 },
    { key: "chess" as const, label: "Ajedrez", icon: Brain },
  ];
  return (
    <div className="space-y-5 pb-24">
      <GlobalDateHeader />
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">Ocio <HelpTip helpKey="learning" /></h1>
        <p className="text-sm text-muted-foreground">Películas, series, videojuegos y ajedrez: disfruta, juega y registra tu tiempo.</p>
      </header>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-xl border bg-muted/30 p-1">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" onClick={() => setTab(key)} aria-pressed={tab === key} className={"flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-sm font-medium transition " + (tab === key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            <Icon className="h-4 w-4" /><span>{label}</span>
          </button>
        ))}
      </div>
      {tab === "movies" ? <MoviesLibrary initialKind="movie" /> : tab === "series" ? <MoviesLibrary initialKind="series" /> : tab === "games" ? <><SteamLibraryPanel onLibraryLoaded={setSteamGames} /><VideoGamesLibrary steamGames={steamGames} /></> : <ChessDashboard />}
    </div>
  );
}
