import { useMemo, useState } from "react";
import {
  AppLink,
  Button,
  EmptyState,
  ErrorPlate,
  FilterChip,
  PageTitle,
  Panel,
  SkeletonRows,
  Stamp,
  useAppQuery,
  useHostTitle,
  useLayoutMode,
  usePageSlot,
  usePortfolioScope,
} from "@bondren/apps-sdk";

function formatMoney(cents: number | null | undefined, currency = "USD"): string {
  if (cents == null) return "Unquoted";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function App() {
  const pageSlot = usePageSlot();
  const layoutMode = useLayoutMode();
  const portfolio = usePortfolioScope();
  const [onlyAtRisk, setOnlyAtRisk] = useState(true);

  useHostTitle("Renewal Risk Radar");

  const scopeParam = portfolio.scope || undefined;

  const radar = useAppQuery(
    ["renewal-risk-radar", scopeParam ?? "default"],
    async (api) => {
      const [renewalsRes, risksRes] = await Promise.all([
        api.GET("/renewals", {
          params: { query: { limit: 50, ...(scopeParam ? { scope: scopeParam } : {}) } },
        }),
        api.GET("/escalations", {
          params: {
            query: {
              limit: 50,
              include_resolved: false,
              ...(scopeParam ? { scope: scopeParam } : {}),
            },
          },
        }),
      ]);
      if (renewalsRes.error) throw new Error("Could not load renewals.");

      const risksByCompany = new Map<
        string,
        Array<{ id: string; title: string; severity: string; evidenceCount: number }>
      >();
      for (const risk of risksRes.data?.items ?? []) {
        const list = risksByCompany.get(risk.company_id) ?? [];
        list.push({
          id: risk.id,
          title: risk.title,
          severity: risk.severity,
          evidenceCount: risk.evidence_count,
        });
        risksByCompany.set(risk.company_id, list);
      }

      return (renewalsRes.data?.items ?? []).map((renewal) => ({
        ...renewal,
        openRisks: risksByCompany.get(renewal.company_id) ?? [],
      }));
    },
  );

  const allItems = radar.data ?? [];
  const visible = useMemo(
    () => (onlyAtRisk ? allItems.filter((item) => item.at_risk || item.openRisks.length > 0) : allItems),
    [allItems, onlyAtRisk],
  );
  const atRiskCount = allItems.filter((item) => item.at_risk || item.openRisks.length > 0).length;
  const exposedCents = allItems
    .filter((item) => item.at_risk)
    .reduce((sum, item) => sum + (item.amount_cents ?? 0), 0);

  const isFullBleed = layoutMode === "full_bleed";

  return (
    <main className={isFullBleed ? "min-h-screen bg-gray-50 px-6 py-6 sm:px-10" : "bg-white px-6 py-5"}>
      <div className={isFullBleed ? "mx-auto max-w-6xl space-y-5" : "space-y-5"}>
        {pageSlot ? (
          <PageTitle
            title="Renewal Risk Radar"
            subtitle={`Page override for "${pageSlot}" combining open renewals with live customer risks.`}
            annotation={scopeParam ? `Scope: ${scopeParam}` : undefined}
            actions={
              <div className="flex items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <AppLink to="?safe_mode=1">Open built-in page</AppLink>
                </Button>
                <Button size="sm" variant="outline" onClick={() => void radar.refetch()}>
                  Refresh
                </Button>
              </div>
            }
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
            <div className="flex items-center gap-2.5">
              <Stamp hue="blue">EXAMPLE APP · PAGE OVERRIDE</Stamp>
              <span className="font-mono text-xs text-gray-600">
                At-risk ARR: {formatMoney(exposedCents)}
              </span>
            </div>
            <Button size="sm" variant="outline" onClick={() => void radar.refetch()}>
              Refresh
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <FilterChip pressed={onlyAtRisk} count={atRiskCount} onClick={() => setOnlyAtRisk(true)}>
            At risk or open flags
          </FilterChip>
          <FilterChip pressed={!onlyAtRisk} count={allItems.length} onClick={() => setOnlyAtRisk(false)}>
            All open renewals
          </FilterChip>
        </div>

        <Panel title="Upcoming renewals" count={visible.length}>
          {radar.isPending ? (
            <div className="p-4">
              <SkeletonRows rows={5} />
            </div>
          ) : radar.isError ? (
            <div className="p-4">
              <ErrorPlate message="Could not load renewal data." onRetry={() => void radar.refetch()} />
            </div>
          ) : visible.length === 0 ? (
            <EmptyState message="No renewals match the selected filter." />
          ) : (
            <ul className="divide-y divide-gray-100">
              {visible.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AppLink
                        to={`/companies/${encodeURIComponent(item.company_id)}`}
                        className="font-medium text-gray-900 hover:text-blue-700 hover:underline"
                      >
                        {item.company_name}
                      </AppLink>
                      {item.at_risk && <Stamp hue="amber">AT RISK</Stamp>}
                    </div>
                    <p className="font-mono text-xs text-gray-500">
                      Owner: {item.owner ?? "Unassigned"} · Target close: {item.close_date ?? "TBD"}
                    </p>
                    {item.openRisks.map((risk) => (
                      <p key={risk.id} className="text-xs text-gray-700">
                        <span className="font-mono text-[11px] uppercase text-red-700">
                          [{risk.severity}]
                        </span>{" "}
                        {risk.title} ({risk.evidenceCount} evidence)
                      </p>
                    ))}
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-gray-900">
                    {formatMoney(item.amount_cents, item.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </main>
  );
}
