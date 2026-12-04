import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Download, Eye, EyeOff, GripVertical, LogOut, Menu, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/common/HelpTip";
import { PersonalAssistant } from "@/components/assistant/PersonalAssistant";
import { DESKTOP_NAV_GROUPS, NAV_ITEMS, type NavItem } from "@/components/shell/nav-items";
import { useAuth } from "@/hooks/use-auth";
import { profileKeys, useProfile, useProfileMediaUrl } from "@/hooks/use-profile";
import { profileService } from "@/services/profile.service";
import { useAppointmentReminders } from "@/hooks/use-appointment-reminders";
import { toast } from "sonner";
import { useTheme } from "@/hooks/use-theme";
import { useMedicationReminders } from "@/hooks/use-medication-reminders";
import { useHydrationReminders } from "@/hooks/use-hydration-reminders";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { SkinBranding } from "@/components/shell/SkinBranding";
import { SleepAbsencePrompt } from "@/components/health/SleepAbsencePrompt";
import { UniversalCapture } from "@/components/common/UniversalCapture";

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const STORAGE_KEY = "personal-os:sidebar-collapsed";
const LEGACY_ORGANIZATION_KEYS = ["habitos", "planeador", "trabajo"];
const LEGACY_DEFAULT_MODULE_ORDER = ["inicio","habitos","planeador","salud","finanzas","diario","alarmas","vida","aprendizaje","ocio","relaciones","trabajo","espiritualidad","ia","gamificacion","perfil"];
function isMenuModuleHidden(key: string, hidden: string[]) {
  if (key === "organizacion") {
    return hidden.includes("organizacion") || LEGACY_ORGANIZATION_KEYS.every((legacyKey) => hidden.includes(legacyKey));
  }
  if (LEGACY_ORGANIZATION_KEYS.includes(key)) {
    return hidden.includes("organizacion") || hidden.includes(key) || LEGACY_ORGANIZATION_KEYS.every((legacyKey) => hidden.includes(legacyKey));
  }
  return hidden.includes(key);
}

function useCollapsed() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) setCollapsed(stored === "1");
  }, []);

  return {
    collapsed,
    toggle: () =>
      setCollapsed((value) => {
        const next = !value;
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
        return next;
      }),
  };
}

function orderedAllItems(order: string[] | undefined) {
  const originalOrder = order ?? [];
  const savedOrder = [...originalOrder];
  // Keep Ocio visible near the top even for profiles that still carry the old saved menu order.
  const ocioIndex = savedOrder.indexOf("ocio");
  if (ocioIndex >= 0) {
    const [ocioKey] = savedOrder.splice(ocioIndex, 1);
    const wellbeingAnchor = savedOrder.indexOf("emociones");
    savedOrder.splice(wellbeingAnchor >= 0 ? wellbeingAnchor + 1 : Math.min(5, savedOrder.length), 0, ocioKey);
  }
  const keys = [...savedOrder, ...NAV_ITEMS.map((item) => item.key)];
  const rank = new Map<string, number>();
  keys.forEach((key, index) => { if (!rank.has(key)) rank.set(key, index); });
  const legacyOrganizationPositions = ["habitos", "planeador", "trabajo"]
    .map((key) => savedOrder.indexOf(key))
    .filter((index) => index >= 0);
  if (legacyOrganizationPositions.length && !savedOrder.includes("organizacion")) {
    rank.set("organizacion", Math.min(...legacyOrganizationPositions));
  }
  const untouchedLegacyDefault = originalOrder.length === LEGACY_DEFAULT_MODULE_ORDER.length &&
    originalOrder.every((key, index) => key === LEGACY_DEFAULT_MODULE_ORDER[index]);
  if (untouchedLegacyDefault) {
    const organizationRank = rank.get("organizacion");
    if (organizationRank !== undefined) rank.set("finanzas", organizationRank + 0.5);
  }
  return NAV_ITEMS.filter((item) => item.key !== "perfil")
    .sort((a, b) => (rank.get(a.key) ?? 999) - (rank.get(b.key) ?? 999));
}

function ProfileBlock({ collapsed }: { collapsed: boolean }) {
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const name =
    profile?.display_name ??
    profile?.full_name ??
    user?.email?.split("@")[0] ??
    "Mi cuenta";
  const avatarUrl = useProfileMediaUrl(profile?.avatar_url).data;

  return (
    <Link
      to="/perfil"
      search={(p: Record<string, unknown>) => p}
      title="Perfil y configuración"
      className={cn(
        "flex items-center gap-3 rounded-xl hover:bg-sidebar-accent",
        collapsed && "justify-center",
      )}
    >
      <Avatar className="h-10 w-10 border border-sidebar-border">
        {avatarUrl && <AvatarImage src={avatarUrl} alt={name} />}
        <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-foreground">
          {name.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      {!collapsed && (
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-sidebar-foreground">{name}</p>
          <p className="truncate text-xs text-muted-foreground">Perfil y configuración</p>
        </div>
      )}
    </Link>
  );
}

function useSignOut() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  return async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    void navigate({ to: "/auth", replace: true });
  };
}

export function AppShell({ children }: { children: ReactNode }) {
  const { collapsed, toggle } = useCollapsed();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [menuEditing, setMenuEditing] = useState(false);
  const [menuSaving, setMenuSaving] = useState(false);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<string | null>(null);
  const dragState = useRef<{ key: string; pointerId: number; startY: number; active: boolean; targetKey: string | null; order: string[] } | null>(null);
  const menuSaveSequence = useRef(0);
  const menuSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const routeSearch = useRouterState({ select: (state) => state.location.search as Record<string, unknown> });
  const signOut = useSignOut();
  const { data: profile } = useProfile();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { theme, skin } = useTheme();
  useMedicationReminders();
  useHydrationReminders();
  useAppointmentReminders();

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const installApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") toast.success("POS se está instalando en tu dispositivo.");
    setInstallPrompt(null);
  };

  const allItems = useMemo(() => orderedAllItems(profile?.module_order), [profile?.module_order]);
  const orderedItems = allItems;
  const hiddenModules = profile?.hidden_modules ?? [];
  const items = useMemo(() => orderedItems.filter((item) => !isMenuModuleHidden(item.key, hiddenModules)), [orderedItems, profile?.hidden_modules]);
  const menuItems = menuEditing ? orderedItems : items;

  const persistMenu = (order: string[], hidden: string[]) => {
    if (!user?.id) return;
    const sequence = ++menuSaveSequence.current;
    const key = profileKeys.profile(user.id);
    const previous = queryClient.getQueryData(key);

    // Reflect the new order immediately; persist menu changes in sequence.
    queryClient.setQueryData(key, (current: any) =>
      current ? { ...current, module_order: order, hidden_modules: hidden } : current,
    );
    setMenuSaving(true);

    const save = async () => {
      try {
        const saved = await profileService.upsert(user.id, { module_order: order, hidden_modules: hidden });
        if (sequence === menuSaveSequence.current) queryClient.setQueryData(key, saved);
      } catch (error) {
        if (sequence === menuSaveSequence.current) {
          if (previous !== undefined) queryClient.setQueryData(key, previous);
          toast.error(error instanceof Error ? "No se pudo guardar el menú: " + error.message : "No se pudo guardar el menú.");
        }
      } finally {
        if (sequence === menuSaveSequence.current) setMenuSaving(false);
      }
    };

    const next = menuSaveQueue.current.catch(() => undefined).then(save);
    menuSaveQueue.current = next;
  };

  const toggleMenuItem = (key: string, visible: boolean) => {
    const hidden = key === "organizacion"
      ? visible
        ? hiddenModules.filter((item) => item !== "organizacion" && !LEGACY_ORGANIZATION_KEYS.includes(item))
        : Array.from(new Set([...hiddenModules, "organizacion"]))
      : visible
        ? hiddenModules.filter((item) => item !== key && !(LEGACY_ORGANIZATION_KEYS.includes(key) && item === "organizacion"))
        : Array.from(new Set([...hiddenModules.filter((item) => item !== "organizacion"), key]));
    void persistMenu(allItems.map((item) => item.key), hidden);
  };

  const moveMenuItem = (key: string, direction: -1 | 1) => {
    const currentIndex = orderedItems.findIndex((item) => item.key === key);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= orderedItems.length) return;
    const nextOrder = orderedItems.map((item) => item.key);
    [nextOrder[currentIndex], nextOrder[targetIndex]] = [nextOrder[targetIndex], nextOrder[currentIndex]];
    void persistMenu(nextOrder, hiddenModules);
  };

  const currentNavItem = items.find((item) => pathname.startsWith(item.to));
  const currentHelpKey = currentNavItem?.helpKey ?? "dashboard";

  const background = profile?.background_url ?? null;
  // Only uploaded images are custom backgrounds. A legacy hex value in
  // background_url must never override the color selected in the profile.
  const bgImageUrl = useProfileMediaUrl(background && !background.startsWith("#") ? background : null).data;
  const style: CSSProperties = {
    backgroundColor: "var(--workspace-background, var(--background))",
    backgroundImage: bgImageUrl
      ? `linear-gradient(color-mix(in oklab, var(--background) 34%, transparent),color-mix(in oklab, var(--background) 50%, transparent)),url(${bgImageUrl})`
      : undefined,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundAttachment: "fixed",
  };

  // Reuse the uploaded photo in the desktop sidebar's open areas.
  // The navigation list itself keeps its own solid surface for legibility.
  const sidebarStyle: CSSProperties | undefined = bgImageUrl
    ? {
        backgroundColor: "var(--sidebar)",
        backgroundImage: `linear-gradient(color-mix(in oklab, var(--sidebar) 26%, transparent),color-mix(in oklab, var(--sidebar) 40%, transparent)),url(${bgImageUrl})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }
    : undefined;


  const renderMenuItem = (
    item: NavItem,
    options: { forceExpanded?: boolean; onNavigate?: () => void; hideHelp?: boolean; reorderable?: boolean; compact?: boolean } = {},
  ) => {
    const visible = !isMenuModuleHidden(item.key, hiddenModules);
    const expanded = options.forceExpanded ?? !collapsed;
    const canReorder = options.reorderable !== false && orderedItems.some((entry) => entry.key === item.key);
    const menuIndex = orderedItems.findIndex((entry) => entry.key === item.key);
    const isActive = pathname.startsWith(item.to) &&
      (!item.search || (routeSearch.tab ?? "habitos") === item.search.tab);
    return (
      <div key={item.key} data-sidebar-item-key={item.key}
        className={cn("flex min-w-0 items-center gap-1 rounded-xl transition-colors", !visible && "opacity-55", draggingKey === item.key && "opacity-45", dragTarget === item.key && "bg-sidebar-accent ring-2 ring-sidebar-primary/60")}>
        {expanded && canReorder && <button type="button" aria-label={"Arrastrar para reordenar " + item.label} title="Arrastra para cambiar de posición"
          className="flex h-7 w-4 shrink-0 touch-none cursor-grab items-center justify-center rounded text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-primary active:cursor-grabbing"
          onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            dragState.current = { key: item.key, pointerId: event.pointerId, startY: event.clientY, active: false, targetKey: null, order: orderedItems.map((entry) => entry.key) };
          }}
          onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
            const current = dragState.current;
            if (!current || current.key !== item.key || current.pointerId !== event.pointerId) return;
            if (!current.active && Math.abs(event.clientY - current.startY) < 5) return;
            if (!current.active) { current.active = true; setDraggingKey(current.key); }
            event.preventDefault();
            const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-sidebar-item-key]");
            const targetKey = target?.dataset.sidebarItemKey;
            current.targetKey = targetKey && targetKey !== current.key ? targetKey : null;
            setDragTarget(current.targetKey);
          }}
          onPointerUp={(event: PointerEvent<HTMLButtonElement>) => {
            const current = dragState.current;
            if (!current || current.key !== item.key || current.pointerId !== event.pointerId) return;
            dragState.current = null; setDraggingKey(null); setDragTarget(null);
            const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-sidebar-item-key]");
            const targetKey = hit?.dataset.sidebarItemKey ?? current.targetKey;
            if (!current.active || !targetKey) return;
            const nextOrder = [...current.order];
            const from = nextOrder.indexOf(current.key); const to = nextOrder.indexOf(targetKey);
            if (from < 0 || to < 0 || from === to) return;
            nextOrder.splice(from, 1); nextOrder.splice(to, 0, current.key);
            void persistMenu(nextOrder, hiddenModules);
          }}
          onPointerCancel={(event: PointerEvent<HTMLButtonElement>) => {
            const current = dragState.current;
            if (!current || current.key !== item.key || current.pointerId !== event.pointerId) return;
            dragState.current = null; setDraggingKey(null); setDragTarget(null);
          }}>
          <GripVertical className="h-4 w-4" />
        </button>}
        <Link to={item.to} search={(p: Record<string, unknown>) => ({ ...p, ...item.search })} preload="intent" preloadDelay={0} title={item.label}
          onClick={options.onNavigate}
          className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent", options.compact && "min-h-[32px] py-1", !expanded && "flex-none justify-center px-0", isActive && "bg-sidebar-accent")}>
          <item.icon className="h-[18px] w-[18px] shrink-0" />
          {expanded && <span className="truncate">{item.label}</span>}
        </Link>
        {menuEditing && expanded && canReorder && <div className="flex shrink-0 flex-col">
          <Button type="button" size="icon" variant="ghost" className="h-5 w-6" aria-label={"Subir " + item.label}
            title="Subir módulo" disabled={menuSaving || menuIndex <= 0}
            onClick={() => moveMenuItem(item.key, -1)}>
            <ChevronUp className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-5 w-6" aria-label={"Bajar " + item.label}
            title="Bajar módulo" disabled={menuSaving || menuIndex < 0 || menuIndex >= orderedItems.length - 1}
            onClick={() => moveMenuItem(item.key, 1)}>
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        </div>}
        {menuEditing ? <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" disabled={menuSaving}
          title={(visible ? "Ocultar " : "Mostrar ") + item.label} aria-label={(visible ? "Ocultar " : "Mostrar ") + item.label}
          onClick={() => toggleMenuItem(item.key, !visible)}>
          {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </Button> : (expanded && !options.hideHelp && <HelpTip helpKey={item.helpKey} />)}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground" style={style}>
      <SleepAbsencePrompt />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-sidebar-border md:flex",
          collapsed ? "w-[76px]" : "w-[248px]",
        )}
        style={sidebarStyle}
      >
        <div
          className={cn(
            "sidebar-branding-header relative flex shrink-0 flex-col items-center justify-start gap-2 border-b border-sidebar-border bg-sidebar/35 px-4 pb-2 pt-2 backdrop-blur-sm",
            collapsed ? "sidebar-branding-header--collapsed h-[96px] min-h-[96px]" : "sidebar-branding-header--expanded h-[128px] min-h-[128px]",
          )}
        >
          <SkinBranding skin={skin} collapsed={collapsed} sidebar />
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 h-8 w-8 shrink-0"
            onClick={toggle}
            aria-label={collapsed ? "Expandir menú" : "Contraer menú"}
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </Button>
        </div>

        <nav aria-label="Navegación de escritorio" className="sidebar-nav sidebar-nav--direct flex min-h-0 flex-1 flex-col gap-1 overflow-hidden bg-sidebar px-2 py-3">
          <div className="mb-1 flex items-center justify-between">
            {!collapsed && <span className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/55">Espacios</span>}
            <Button type="button" size="icon" variant={menuEditing ? "secondary" : "ghost"} className="h-8 w-8"
              onClick={() => setMenuEditing((current) => !current)} aria-label="Opciones del menú" title="Opciones del menú" aria-pressed={menuEditing}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
          </div>
          {menuEditing ? (
            <div className="flex min-h-0 flex-col gap-1 overflow-y-auto pr-1">
              {orderedItems.map((item) => renderMenuItem(item, { hideHelp: true, compact: true }))}
            </div>
          ) : (
            <>
            {renderMenuItem(NAV_ITEMS.find((item) => item.key === "inicio")!, { reorderable: false, compact: true })}
            {DESKTOP_NAV_GROUPS.map((group) => {
              const groupItems = group.items.filter((item) => menuEditing || !isMenuModuleHidden(item.key, hiddenModules));
              if (groupItems.length === 0) return null;
  
              // A one-item area (Finanzas) is itself the direct destination:
              // avoid showing a redundant "Finanzas → Finanzas" two-step menu.
              if (groupItems.length === 1) {
                return (
                  <div key={group.key}>
                    {renderMenuItem(groupItems[0], { reorderable: false, hideHelp: true, compact: true })}
                  </div>
                );
              }
  
              return (
                <section key={group.key} className="sidebar-nav-group min-w-0">
                  <div
                    aria-label={group.label}
                    className={cn(
                      "sidebar-area-label flex h-5 w-full items-center gap-2 rounded-lg px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/65",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <group.icon className="h-3.5 w-3.5 shrink-0" />
                    {!collapsed && <span className="min-w-0 truncate">{group.label}</span>}
                  </div>
                  <div className="ml-2 flex min-w-0 flex-col gap-0.5 border-l border-sidebar-border pl-1">
                    {groupItems.map((item) => renderMenuItem(item, { reorderable: false, hideHelp: true, compact: true }))}
                  </div>
                </section>
              );
            })}
            </>
          )}
        </nav>

        <div className="border-t border-sidebar-border bg-sidebar/35 p-3 backdrop-blur-sm">
          <ProfileBlock collapsed={collapsed} />
          {installPrompt && <Button type="button" variant="outline" size="sm" onClick={() => void installApp()} className={cn("mt-2 w-full gap-2", collapsed ? "justify-center px-0" : "justify-start")}><Download className="h-4 w-4" />{!collapsed && <span>Instalar POS</span>}</Button>}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void signOut()}
            className={cn("mt-2 w-full gap-2", collapsed ? "justify-center px-0" : "justify-start")}
          >
            <LogOut className="h-4 w-4" />
            {!collapsed && <span>Cerrar sesión</span>}
          </Button>
        </div>
      </aside>

      <div className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/90 px-3 backdrop-blur md:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => setMobileMenuOpen(true)} aria-label="Abrir menú de módulos">
            <Menu className="h-5 w-5" />
          </Button>
          <SkinBranding skin={skin} compact />
        </div>
        <div className="flex items-center gap-1">
          <HelpTip helpKey={currentHelpKey} />
          {installPrompt && <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl px-2" onClick={() => void installApp()}><Download className="h-4 w-4" /><span className="text-xs">Instalar</span></Button>}
          <ProfileBlock collapsed />
          <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label="Cerrar sesión">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <main
        className={cn(
          "app-shell-main w-full px-4 pb-10 pt-4 md:pb-10 md:pt-8 md:px-8",
          collapsed
            ? "md:ml-[76px] md:w-[calc(100%_-_76px)]"
            : "md:ml-[248px] md:w-[calc(100%_-_248px)]",
        )}
      >
        <div className="mx-auto w-full max-w-none">{children}</div>
      </main>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="h-[100dvh] w-[min(88vw,360px)] overflow-y-auto px-4 pb-6 pt-[calc(env(safe-area-inset-top)+1rem)]">
          <SheetHeader className="mb-4 pr-8 text-left">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <SheetTitle>Personal OS</SheetTitle>
                <SheetDescription>Todos tus espacios, en un solo menú.</SheetDescription>
              </div>
              <Button type="button" size="sm" variant={menuEditing ? "secondary" : "outline"} className="shrink-0"
                disabled={menuSaving}
                onClick={() => setMenuEditing((value) => !value)}
                aria-pressed={menuEditing}>
                <SlidersHorizontal className="mr-1.5 h-4 w-4" />{menuEditing ? "Listo" : "Ordenar"}
              </Button>
            </div>
          </SheetHeader>
          <nav aria-label="Módulos de Personal OS" className="space-y-1.5">
            {menuItems.map((item) => renderMenuItem(item, {
              forceExpanded: true,
              hideHelp: true,
              onNavigate: () => setMobileMenuOpen(false),
            }))}
          </nav>
          <div className="mt-5 border-t border-border pt-4">
            <ProfileBlock collapsed={false} />
            <Button type="button" variant="ghost" size="sm" onClick={() => void signOut()} className="mt-2 w-full justify-start gap-2">
              <LogOut className="h-4 w-4" />Cerrar sesión
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      <UniversalCapture />
      <PersonalAssistant />
    </div>
  );
}
