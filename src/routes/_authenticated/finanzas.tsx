import { lazy, Suspense, useEffect, useMemo, useState } from "react";

const CategoryDonut = lazy(() => import("@/components/finance/FinanceCharts").then((module) => ({ default: module.CategoryDonut })));
const DailyBars = lazy(() => import("@/components/finance/FinanceCharts").then((module) => ({ default: module.DailyBars })));
const FinanceAdvancedPanel = lazy(() => import("@/components/finance/FinanceAdvancedPanel").then((module) => ({ default: module.FinanceAdvancedPanel })));
import { ArrowLeft, Eye, EyeOff, Plus, Search, Settings2, Tags, Wallet } from "lucide-react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState, LoadingState } from "@/components/common/States";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { TransactionDialog } from "@/components/finance/TransactionDialog";
import { TransactionDetail } from "@/components/finance/TransactionDetail";
import { TransactionList } from "@/components/finance/TransactionList";
import { AccountDialog } from "@/components/finance/AccountDialog";
import { CategoryManagerDialog } from "@/components/finance/CategoryManagerDialog";
import { TitheSettingsDialog } from "@/components/finance/TitheSettingsDialog";
import { useGlobalDate } from "@/hooks/use-global-date";
import {
  useAccounts,
  useBalanceRows,
  useFinanceCategories,
  useFinanceMutations,
  useFinanceSettings,
  useTransactions,
} from "@/hooks/use-finance";
import {
  accountBalances,
  balanceOf,
  byCategory,
  dailySeries,
  sumBy,
  titheLedger,
  totalBalance,
} from "@/lib/finance-math";
import { buildPeriod, formatPeriod, PERIOD_LABEL, type PeriodKind } from "@/lib/period";
import { formatMoney } from "@/lib/money";
import { getCategoryIconName, getIcon } from "@/lib/finance-icons";
import { cn } from "@/lib/utils";
import { categoryAppliesTo, TITHE_BASIS_LABEL } from "@/domain/finance";
import type { FinanceAccount, FinanceCategory, FinanceTransaction, TransactionType } from "@/domain/finance";
import { HelpTip } from "@/components/common/HelpTip";

export const Route = createFileRoute("/_authenticated/finanzas")({
  head: () => ({
    meta: [
      { title: "Finanzas — Personal OS" },
      {
        name: "description",
        content: "Registra ingresos y gastos y revísalos por categorías, historial y período.",
      },
      { property: "og:title", content: "Finanzas — Personal OS" },
      {
        property: "og:description",
        content: "Registra ingresos y gastos y revísalos por categorías, historial y período.",
      },
    ],
  }),
  component: FinancePage,
});

type FinanceTab = "resumen" | "gastos" | "ingresos" | "historial" | "diezmo" | "herramientas";
const UNCATEGORIZED = "__uncategorized__";

function CategoryExplorer({
  type,
  transactions,
  categories,
  selectedId,
  onSelect,
  accounts,
  hideAmounts,
  onOpen,
}: {
  type: "expense" | "income";
  transactions: FinanceTransaction[];
  categories: FinanceCategory[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  accounts: FinanceAccount[];
  hideAmounts: boolean;
  onOpen: (tx: FinanceTransaction) => void;
}) {
  const rows = useMemo(() => {
    const applicable = categories.filter(
      (category) => category.active && categoryAppliesTo(category.kind, type),
    );
    const categoryRows = applicable.map((category) => {
      const items = transactions.filter(
        (tx) => tx.type === type && tx.category_id === category.id,
      );
      return {
        id: category.id,
        name: category.name,
        color: category.color,
        icon: getCategoryIconName(category.name, category.icon),
        count: items.length,
        total: sumBy(items, type),
      };
    });

    const uncategorized = transactions.filter(
      (tx) => tx.type === type && !tx.category_id,
    );
    if (uncategorized.length > 0) {
      categoryRows.push({
        id: UNCATEGORIZED,
        name: "Sin categoría",
        color: "#94a3b8",
        icon: "Circle",
        count: uncategorized.length,
        total: sumBy(uncategorized, type),
      });
    }

    // Do not clutter the explorer with categories that have no movements in this period.
    return categoryRows.filter((row) => row.count > 0).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [categories, transactions, type]);

  const [categoryQuery, setCategoryQuery] = useState("");
  const normalizedCategoryQuery = categoryQuery.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").trim();
  const visibleRows = normalizedCategoryQuery ? rows.filter((row) => row.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").includes(normalizedCategoryQuery)) : rows;
  const selected = rows.find((row) => row.id === selectedId);
  const detailItems = selectedId
    ? transactions.filter(
        (tx) =>
          tx.type === type &&
          (selectedId === UNCATEGORIZED
            ? !tx.category_id
            : tx.category_id === selectedId),
      )
    : [];

  if (selectedId) {
    return (
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <Button
            size="icon"
            variant="outline"
            className="h-9 w-9 rounded-full"
            onClick={() => onSelect(null)}
            aria-label="Volver a categorías"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {selected && (
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${selected.color}22` }}
                >
                  {(() => {
                    const Icon = getIcon(selected.icon);
                    return <Icon className="h-4 w-4" style={{ color: selected.color }} />;
                  })()}
                </span>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold">{selected?.name ?? "Categoría"}</h2>
                <p className="text-xs text-muted-foreground">
                  {detailItems.length} movimiento{detailItems.length === 1 ? "" : "s"} en {type === "expense" ? "gastos" : "ingresos"}
                </p>
              </div>
            </div>
          </div>
          <p className={cn(
            "text-base font-semibold tabular-nums",
            type === "income" ? "text-success" : "text-destructive",
          )}>
            {hideAmounts ? "••••" : formatMoney(selected?.total ?? 0)}
          </p>
        </div>

        {detailItems.length === 0 ? (
          <EmptyState
            title="No hay movimientos aquí"
            description="Esta categoría no tiene registros en el período seleccionado."
          />
        ) : (
          <TransactionList
            transactions={detailItems}
            accounts={accounts}
            categories={categories}
            hideAmounts={hideAmounts}
            onOpen={onOpen}
          />
        )}
      </section>
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title={type === "expense" ? "Aún no tienes categorías de gastos" : "Aún no tienes categorías de ingresos"}
        description="Crea categorías para poder explorar tus movimientos de forma ordenada."
      />
    );
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{type === "expense" ? "Gastos por categoría" : "Ingresos por categoría"}</h2>
        <p className="text-sm text-muted-foreground">
          Toca una categoría para entrar y ver solamente sus registros.
        </p>
      </div>
      <div className="relative max-w-lg"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"/><Input value={categoryQuery} onChange={(event) => setCategoryQuery(event.target.value)} placeholder="Buscar categoría, por ejemplo Mercado…" aria-label="Buscar categoría" className="pl-8"/></div>
      {visibleRows.length === 0 && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No hay categorías que coincidan con «{categoryQuery}».</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {visibleRows.map((row) => {
          const Icon = getIcon(row.icon);
          const countLabel = row.count === 1 ? "1 registro" : `${row.count} registros`;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelect(row.id)}
              className="glass flex items-center gap-3 rounded-2xl p-4 text-left transition-colors hover:bg-accent/50"
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: `${row.color}22` }}
              >
                <Icon className="h-5 w-5" style={{ color: row.color }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{row.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {countLabel}
                </span>
              </span>
              <span className={cn(
                "text-right text-sm font-semibold tabular-nums",
                type === "income" ? "text-success" : "text-destructive",
              )}>
                {hideAmounts ? "••••" : formatMoney(row.total)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function FinancePage() {
  const { date } = useGlobalDate();
  const navigate = useNavigate();
  const routerState = useRouterState();
  const requestedCapture = (routerState.location.search as Record<string, unknown>).capture;
  const [captureType, setCaptureType] = useState<TransactionType>("expense");
  const [periodKind, setPeriodKind] = useState<PeriodKind>("month");
  const [custom, setCustom] = useState({ start: date, end: date });
  const period = useMemo(
    () => buildPeriod(periodKind, date, custom),
    [periodKind, date, custom],
  );

  const accounts = useAccounts();
  const categories = useFinanceCategories();
  const settings = useFinanceSettings();
  const balanceRows = useBalanceRows();
  const transactions = useTransactions({ from: period.start, to: period.end });
  const titheHistory = useTransactions({ from: "1900-01-01", to: period.end });
  const mutations = useFinanceMutations();

  const [tab, setTab] = useState<FinanceTab>("resumen");
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState<string | null>(null);
  const [selectedIncomeCategory, setSelectedIncomeCategory] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyAccountId, setHistoryAccountId] = useState("all");
  const [historyType, setHistoryType] = useState<"all" | "income" | "expense">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceTransaction | null>(null);
  const [deleting, setDeleting] = useState<FinanceTransaction | null>(null);
  const [selected, setSelected] = useState<FinanceTransaction | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [titheOpen, setTitheOpen] = useState(false);
  const [accountDialog, setAccountDialog] = useState<{
    open: boolean;
    account: FinanceAccount | null;
  }>({ open: false, account: null });

  useEffect(() => {
    if (requestedCapture !== "expense" && requestedCapture !== "income") return;
    setCaptureType(requestedCapture);
    setTab(requestedCapture === "expense" ? "gastos" : "ingresos");
    setEditing(null);
    setDialogOpen(true);
    void navigate({
      to: "/finanzas",
      search: (previous: Record<string, unknown>) => ({ ...previous, capture: undefined }),
      replace: true,
    } as never);
  }, [requestedCapture, navigate]);

  const list = transactions.data ?? [];
  const accountList = accounts.data ?? [];
  const categoryList = categories.data ?? [];
  const frequentCategoryIds = useMemo(() => {
    const scores: Record<"expense" | "income", Map<string, { count: number; lastUsed: string }>> = {
      expense: new Map(),
      income: new Map(),
    };
    for (const tx of titheHistory.data ?? []) {
      if ((tx.type !== "expense" && tx.type !== "income") || !tx.category_id) continue;
      const current = scores[tx.type].get(tx.category_id);
      const lastUsed = tx.occurred_on + "T" + (tx.occurred_time ?? "00:00:00");
      scores[tx.type].set(tx.category_id, {
        count: (current?.count ?? 0) + 1,
        lastUsed: current && current.lastUsed > lastUsed ? current.lastUsed : lastUsed,
      });
    }
    return {
      expense: [...scores.expense.entries()].sort((a, b) => b[1].count - a[1].count || b[1].lastUsed.localeCompare(a[1].lastUsed)).slice(0, 5).map(([id]) => id),
      income: [...scores.income.entries()].sort((a, b) => b[1].count - a[1].count || b[1].lastUsed.localeCompare(a[1].lastUsed)).slice(0, 5).map(([id]) => id),
    };
  }, [titheHistory.data]);
  const balances = accountBalances(balanceRows.data ?? []);
  const total = totalBalance(accountList, balances);
  const expenses = sumBy(list, "expense");
  const income = sumBy(list, "income");

  const hideAmounts = settings.data ? !settings.data.show_money_in_dashboard : false;
  const money = (value: number) => (hideAmounts ? "••••" : formatMoney(value));

  const categoryMeta = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    for (const category of categoryList) {
      map.set(category.id, { name: category.name, color: category.color });
    }
    return map;
  }, [categoryList]);

  const expenseSlices = useMemo(
    () => byCategory(list, "expense", categoryMeta),
    [list, categoryMeta],
  );
  const incomeSlices = useMemo(
    () => byCategory(list, "income", categoryMeta),
    [list, categoryMeta],
  );
  const series = useMemo(() => dailySeries(list), [list]);

  const historyVisible = useMemo(() => {
    const needle = historySearch.trim().toLocaleLowerCase();
    return list.filter((tx) => {
      const matchesAccount =
        historyAccountId === "all" ||
        tx.account_id === historyAccountId ||
        (tx.type === "transfer" && tx.transfer_account_id === historyAccountId);
      if (!matchesAccount) return false;
      if (historyType !== "all" && tx.type !== historyType) return false;
      if (!needle) return true;

      const categoryName = tx.category_id
        ? categoryMeta.get(tx.category_id)?.name ?? ""
        : "sin categoria";
      const haystack = [
        tx.note ?? "",
        categoryName,
        ...(tx.tags ?? []),
        tx.type,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return haystack.includes(needle);
    });
  }, [list, historySearch, historyAccountId, historyType, categoryMeta]);

  const tithe =
    settings.data && titheHistory.data
      ? titheLedger(titheHistory.data, settings.data, period.start, period.end)
      : null;

  const loading = accounts.isLoading || transactions.isLoading;
  const error = accounts.error ?? transactions.error;

  function changeTab(next: string) {
    const value = next as FinanceTab;
    setTab(value);
    if (value !== "gastos") setSelectedExpenseCategory(null);
    if (value !== "ingresos") setSelectedIncomeCategory(null);
  }

  return (
    <div className="space-y-4 pb-24">
      <GlobalDateHeader />

      {tab !== "herramientas" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(["day", "week", "month", "year", "custom"] as PeriodKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setPeriodKind(kind)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    periodKind === kind
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border text-muted-foreground hover:bg-accent",
                  )}
                >
                  {PERIOD_LABEL[kind]}
                </button>
              ))}
            </div>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {formatPeriod(period)}
              <HelpTip helpKey="finance.period" text="Define qué fechas entran en el resumen, las categorías y el historial." />
            </span>
          </div>
  
          {periodKind === "custom" && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 p-3">
              <label className="text-xs text-muted-foreground" htmlFor="finance-from">Desde</label>
              <Input
                id="finance-from"
                type="date"
                value={custom.start}
                onChange={(event) => setCustom((prev) => ({ ...prev, start: event.target.value || prev.start }))}
                className="h-9 w-auto"
              />
              <span className="text-xs text-muted-foreground">a</span>
              <label className="text-xs text-muted-foreground" htmlFor="finance-to">Hasta</label>
              <Input
                id="finance-to"
                type="date"
                value={custom.end}
                onChange={(event) => setCustom((prev) => ({ ...prev, end: event.target.value || prev.end }))}
                className="h-9 w-auto"
              />
            </div>
          )}
        </div>
      )}

      <Tabs value={tab} onValueChange={changeTab} className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          <TabsTrigger value="resumen">Resumen</TabsTrigger>
          <TabsTrigger value="gastos">Gastos</TabsTrigger>
          <TabsTrigger value="ingresos">Ingresos</TabsTrigger>
          <TabsTrigger value="historial">Historial</TabsTrigger>
          <TabsTrigger value="diezmo">Diezmo</TabsTrigger>
          <TabsTrigger value="herramientas">Más herramientas</TabsTrigger>
        </TabsList>

        <TabsContent value="resumen" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="flex items-center gap-2 text-xl font-semibold">
                Resumen financiero
                <HelpTip helpKey="finance" />
              </h1>
              <p className="text-sm text-muted-foreground">
                El resumen no mezcla el historial: aquí ves panorama, cuentas y análisis.
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label={hideAmounts ? "Mostrar montos" : "Ocultar montos"}
                title={hideAmounts ? "Mostrar montos" : "Ocultar montos"}
                onClick={() =>
                  mutations.updateSettings.mutate({ show_money_in_dashboard: hideAmounts })
                }
              >
                {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setCategoriesOpen(true)}>
                <Tags className="h-3.5 w-3.5" /> Categorías
              </Button>
            </div>
          </div>

          <div className="grid min-h-[6.55rem] grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-1.5 sm:grid-cols-2 sm:items-stretch">
            <section
              className="glass h-full min-h-[6.55rem] rounded-2xl border border-primary/25 bg-primary/[0.04] p-3"
              aria-label="Dinero disponible en tus cuentas"
            >
              <div className="flex h-full flex-col justify-center">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Dinero disponible
                </p>
                <p className="mt-0.5 break-words text-xl font-bold tracking-tight tabular-nums sm:text-2xl">
                  {accounts.isLoading || balanceRows.isLoading || accounts.error || balanceRows.error ? "—" : money(total)}
                </p>
                <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                  Total de tus cuentas
                </p>
              </div>
            </section>

            <div className="grid h-full min-h-[6.55rem] grid-rows-2 gap-1.5">
              <button type="button" onClick={() => { setHistoryType("income"); setHistoryAccountId("all"); setHistorySearch(""); setTab("historial"); }}
                className="glass flex min-h-0 flex-col justify-center rounded-2xl p-2.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Ver todos los ingresos: ${money(income)}`}>
                <span className="text-[0.68rem] uppercase tracking-wider text-muted-foreground">Ingresos · Ver movimientos</span>
                <span className="mt-0 text-base font-semibold tabular-nums text-success">{money(income)}</span>
              </button>
              <button type="button" onClick={() => { setHistoryType("expense"); setHistoryAccountId("all"); setHistorySearch(""); setTab("historial"); }}
                className="glass flex min-h-0 flex-col justify-center rounded-2xl p-2.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Ver todos los gastos: ${money(expenses)}`}>
                <span className="text-[0.68rem] uppercase tracking-wider text-muted-foreground">Gastos · Ver movimientos</span>
                <span className="mt-0 text-base font-semibold tabular-nums text-destructive">{money(expenses)}</span>
              </button>
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {accountList.map((account) => {
              const Icon = getIcon(account.icon);
              return (
                <div key={account.id} className="glass flex min-w-[9rem] shrink-0 items-center gap-1 rounded-2xl px-2 py-2">
                  <button type="button"
                    onClick={() => { setHistoryAccountId(account.id); setHistoryType("all"); setHistorySearch(""); setTab("historial"); }}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-xl text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Ver movimientos de ${account.name}`}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: `${account.color}22` }}>
                      <Icon className="h-4 w-4" style={{ color: account.color }} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs text-muted-foreground">{account.name}</span>
                      <span className="block text-sm font-semibold tabular-nums">{money(balanceOf(account, balances))}</span>
                      <span className="block text-[10px] text-muted-foreground">Ver movimientos</span>
                    </span>
                  </button>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Editar cuenta ${account.name}`}
                    onClick={() => setAccountDialog({ open: true, account })}>
                    <Settings2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
            <Button
              variant="outline"
              className="h-auto min-w-[6.5rem] shrink-0 gap-1 rounded-2xl border-dashed text-muted-foreground"
              onClick={() => setAccountDialog({ open: true, account: null })}
            >
              <Plus className="h-4 w-4" /> Cuenta
            </Button>
          </div>

          <Suspense fallback={<LoadingState />}>
            <div className="grid gap-4 lg:grid-cols-2">
              <CategoryDonut
                slices={expenseSlices}
                total={expenses}
                hideAmounts={hideAmounts}
                title="Gastos por categoría"
              />
              <CategoryDonut
                slices={incomeSlices}
                total={income}
                hideAmounts={hideAmounts}
                title="Ingresos por categoría"
              />
            </div>
            <DailyBars data={series} hideAmounts={hideAmounts} />
          </Suspense>

        </TabsContent>

        <TabsContent value="diezmo" className="space-y-4">
          {settings.isLoading || titheHistory.isLoading ? (
            <LoadingState />
          ) : settings.error || titheHistory.error ? (
            <ErrorState message="No pudimos calcular tu diezmo. Revisa la configuración y los movimientos del período." />
          ) : tithe ? (
            <>
              <section className="glass space-y-4 rounded-2xl p-4" aria-label="Resumen del diezmo">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="flex items-center gap-2 text-xl font-semibold">Diezmo ({tithe.percent}%) <HelpTip helpKey="tithe.pending" /></h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {TITHE_BASIS_LABEL[settings.data!.tithe_basis]}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" className="gap-1" onClick={() => setTitheOpen(true)}>
                    <Settings2 className="h-4 w-4" /> Configurar
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { key: "tithe.generated", label: "Generado", value: tithe.generated },
                    { key: "tithe.paid", label: "Pagado", value: tithe.paid },
                    { key: "tithe.pending", label: "Pendiente", value: tithe.pending },
                    { key: "tithe.credit", label: "A favor", value: tithe.credit },
                  ].map((item) => (
                    <div key={item.key} className="rounded-xl border border-border px-3 py-3">
                      <p className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                        {item.label} <HelpTip helpKey={item.key} />
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">{money(item.value)}</p>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-border/70 px-3 py-3">
                  <p className="flex items-center gap-1 text-xs uppercase tracking-wider text-muted-foreground">
                    Saldo anterior <HelpTip helpKey="tithe.carry" />
                  </p>
                  <p className="mt-1 text-base font-semibold tabular-nums">
                    {tithe.opening < 0 ? "A favor " : "Pendiente "}{money(Math.abs(tithe.opening))}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    El saldo pendiente y el crédito se arrastran entre períodos. Cambiar el rango modifica lo generado y pagado en el período sin borrar el saldo anterior.
                  </p>
                </div>
              </section>
            </>
          ) : (
            <EmptyState title="No hay datos para calcular el diezmo" description="Registra ingresos o revisa el criterio configurado para el período." />
          )}
        </TabsContent>

        <TabsContent value="herramientas" className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Herramientas financieras</h2>
            <p className="text-sm text-muted-foreground">Presupuestos, deudas, ahorro, inversiones y fuentes externas están disponibles aquí para no recargar el resumen.</p>
          </div>
          <Suspense fallback={<LoadingState />}><FinanceAdvancedPanel /></Suspense>
        </TabsContent>

        <TabsContent value="gastos">
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message="No pudimos cargar tus gastos." />
          ) : (
            <CategoryExplorer
              type="expense"
              transactions={list}
              categories={categoryList}
              selectedId={selectedExpenseCategory}
              onSelect={setSelectedExpenseCategory}
              accounts={accountList}
              hideAmounts={hideAmounts}
              onOpen={setSelected}
            />
          )}
        </TabsContent>

        <TabsContent value="ingresos">
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message="No pudimos cargar tus ingresos." />
          ) : (
            <CategoryExplorer
              type="income"
              transactions={list}
              categories={categoryList}
              selectedId={selectedIncomeCategory}
              onSelect={setSelectedIncomeCategory}
              accounts={accountList}
              hideAmounts={hideAmounts}
              onOpen={setSelected}
            />
          )}
        </TabsContent>

        <TabsContent value="historial" className="space-y-4">
          <section className="space-y-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                Historial de movimientos
                <HelpTip helpKey="finance.history" text="Aquí sí puedes ver todo junto, ordenado cronológicamente, sin mezclarlo con el resumen." />
              </h2>
              <p className="text-base text-muted-foreground">
                Explora todos los movimientos por fecha, cuenta y tipo. Busca por nota, categoría o etiquetas dentro del período seleccionado.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {([
                ["all", "Todos"],
                ["income", "Ingresos"],
                ["expense", "Gastos"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setHistoryType(value)}
                  className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    historyType === value ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent")}>
                  {label}
                </button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,15rem)]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Buscar, por ejemplo: pan"
                  aria-label="Buscar en el historial"
                  className="h-11 pl-9"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="history-account-filter" className="sr-only">Filtrar por cuenta</label>
                <select
                  id="history-account-filter"
                  value={historyAccountId}
                  onChange={(event) => setHistoryAccountId(event.target.value)}
                  aria-label="Filtrar movimientos por cuenta"
                  className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="all">Todas las cuentas</option>
                  {accountList.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {historyVisible.length} resultado{historyVisible.length === 1 ? "" : "s"} en {formatPeriod(period)}
              </span>
              {historySearch && (
                <button
                  type="button"
                  className="hover:text-foreground"
                  onClick={() => setHistorySearch("")}
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>
          </section>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message="No pudimos cargar tu historial." />
          ) : historyVisible.length === 0 ? (
            <EmptyState
              title={historySearch || historyAccountId !== "all" ? "No encontramos movimientos" : "Sin movimientos en este período"}
              description={
                historySearch || historyAccountId !== "all"
                  ? "Prueba con otra búsqueda, elige otra cuenta o cambia el período."
                  : "Registra tu primer gasto o ingreso."
              }
            />
          ) : (
            <TransactionList
              transactions={historyVisible}
              accounts={accountList}
              categories={categoryList}
              hideAmounts={hideAmounts}
              onOpen={setSelected}
            />
          )}
        </TabsContent>
      </Tabs>

      <Button
        size="lg"
        className="fixed bottom-20 right-4 z-30 h-14 w-14 rounded-full shadow-lg sm:bottom-8 sm:right-8"
        aria-label="Nuevo movimiento"
        onClick={() => {
          setCaptureType("expense");
          setEditing(null);
          setDialogOpen(true);
        }}
      >
        <Plus className="h-6 w-6" />
      </Button>

      <TransactionDetail
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
        transaction={selected}
        accounts={accountList}
        categories={categoryList}
        hideAmounts={hideAmounts}
        onEdit={(tx) => {
          setEditing(tx);
          setDialogOpen(true);
        }}
        onDelete={setDeleting}
      />

      <TransactionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        date={date}
        accounts={accountList}
        categories={categoryList}
        frequentCategoryIds={frequentCategoryIds}
        transaction={editing}
        initialType={captureType}
        pending={mutations.createTransaction.isPending || mutations.updateTransaction.isPending}
        onSubmit={async (input) => {
          if (editing) {
            await mutations.updateTransaction.mutateAsync({ id: editing.id, patch: input });
          } else {
            await mutations.createTransaction.mutateAsync(input);
          }
          setDialogOpen(false);
          setEditing(null);
        }}
      />

      <AccountDialog
        open={accountDialog.open}
        onOpenChange={(open) => setAccountDialog((prev) => ({ ...prev, open }))}
        account={accountDialog.account}
        pending={mutations.createAccount.isPending || mutations.updateAccount.isPending}
        onSubmit={async (input) => {
          if (accountDialog.account) {
            await mutations.updateAccount.mutateAsync({ id: accountDialog.account.id, patch: input });
          } else {
            await mutations.createAccount.mutateAsync({ input, position: accountList.length });
          }
          setAccountDialog({ open: false, account: null });
        }}
      />

      <CategoryManagerDialog
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
        categories={categoryList}
      />

      {settings.data && (
        <TitheSettingsDialog
          open={titheOpen}
          onOpenChange={setTitheOpen}
          settings={settings.data}
          pending={mutations.updateSettings.isPending}
          onSubmit={async (patch) => {
            await mutations.updateSettings.mutateAsync(patch);
            setTitheOpen(false);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Eliminar movimiento"
        description="Esta acción no se puede deshacer."
        onConfirm={async () => {
          if (deleting) await mutations.deleteTransaction.mutateAsync(deleting.id);
          setDeleting(null);
        }}
      />
    </div>
  );
}
