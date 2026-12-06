import { useMemo, useState } from "react";
import {
  AppLink,
  Button,
  EmptyState,
  ErrorPlate,
  FilterChip,
  PageTitle,
  Panel,
  SearchInput,
  SkeletonRows,
  Stamp,
  useAppQuery,
  useHostTitle,
  useLayoutMode,
  usePageSlot,
  useRecord,
} from "@bondren/apps-sdk";
import {
  CONFIG,
  classifyReadiness,
  daysUntil,
  evaluateDependencyGate,
  formatCompactArr,
  isEndOfLife,
  sortReadinessRows,
  type LinkedFixSummary,
  type ReadinessBucket,
  type ReadinessRow,
} from "./readiness";

type FilterValue = "all" | "needs_action" | "waiting_fix" | "ready";

function matchesFilter(bucket: ReadinessBucket, filter: FilterValue): boolean {
  if (filter === "all") return true;
  if (filter === "needs_action") return bucket === "action_required" || bucket === "upgrade_blocked";
  return bucket === filter;
}

export function App() {
  const record = useRecord();
  const pageSlot = usePageSlot();
  const layoutMode = useLayoutMode();
  const [filter, setFilter] = useState<FilterValue>("all");
  const [search, setSearch] = useState("");

  useHostTitle("Release Readiness Board");

  const scopedCompanyId =
    record?.kind === "company" ? record.id : (record?.companyId ?? undefined);
  const scopedEnvId = record?.kind === "environment" ? record.id : undefined;

  const board = useAppQuery(
    ["release-readiness-board", scopedCompanyId ?? "all", scopedEnvId ?? "all"],
    async (api) => {
      const [envRes, extRes, renewalRes] = await Promise.all([
        api.GET("/environments", {
          params: {
            query: {
              limit: 25,
              environment_type: "production",
              ...(scopedCompanyId ? { company_id: scopedCompanyId } : {}),
            },
          },
        }),
        api.GET("/external-work", { params: { query: { limit: 20 } } }),
        api.GET("/renewals", { params: { query: { limit: 50 } } }),
      ]);

      if (envRes.error) {
        throw new Error("Could not load customer environments.");
      }

      const rawEnvs = (envRes.data?.items ?? []).filter((env) =>
        scopedEnvId ? env.id === scopedEnvId : true,
      );

      // Load current inventory (exact deployed product versions + K8s/Istio facets).
      const inventories = await Promise.all(
        rawEnvs.map(async (env) => {
          const inv = await api.GET("/environments/{id}/current-inventory", {
            params: { path: { id: env.id } },
          });
          return [env.id, inv.data ?? null] as const;
        }),
      );
      const inventoryByEnv = new Map(inventories);

      // Map unfinished linked engineering tracker items (for example Jira MESH-412) per customer.
      const fixesByCompany = new Map<string, LinkedFixSummary[]>();
      const openWork = (extRes.data?.items ?? []).filter(
        (item) => item.status_category === "unfinished",
      );
      await Promise.all(
        openWork.slice(0, 8).map(async (item) => {
          const issues = await api.GET("/external-work/issues", {
            params: {
              query: {
                provider_key: item.provider_key,
                external_id: item.external_id,
                limit: 50,
              },
            },
          });
          const summary: LinkedFixSummary = {
            displayKey: item.display_key,
            targetRelease: item.target_release ?? null,
            status: item.status,
          };
          for (const linked of issues.data?.items ?? []) {
            const list = fixesByCompany.get(linked.company_id) ?? [];
            if (!list.some((existing) => existing.displayKey === summary.displayKey)) {
              list.push(summary);
              fixesByCompany.set(linked.company_id, list);
            }
          }
        }),
      );

      // Join nearest open renewal window and forecast ARR per company.
      const renewalByCompany = new Map<
        string,
        { closeDate: string | null; amountCents: number | null; currency: string }
      >();
      for (const renewal of renewalRes.data?.items ?? []) {
        const existing = renewalByCompany.get(renewal.company_id);
        if (!existing || (renewal.close_date && (!existing.closeDate || renewal.close_date < existing.closeDate))) {
          renewalByCompany.set(renewal.company_id, {
            closeDate: renewal.close_date ?? null,
            amountCents: renewal.amount_cents ?? null,
            currency: renewal.currency || "USD",
          });
        }
      }

      const rows: ReadinessRow[] = rawEnvs.map((env) => {
        const inv = inventoryByEnv.get(env.id);
        const products = inv?.products ?? [];
        const matched =
          products.find((p) =>
            p.name.toLowerCase().includes(CONFIG.productName.toLowerCase()),
          ) ?? products[0];
        const allFacets = [
          ...(inv?.facets ?? []),
          ...(matched?.facets ?? []),
        ];
        const version = matched?.version?.trim() || null;
        const productLabel = matched
          ? `${matched.name}${version ? ` ${version}` : ""}`
          : `${CONFIG.productName} (unreported)`;
        const gate = evaluateDependencyGate(allFacets);
        const linkedFixes = fixesByCompany.get(env.company_id) ?? [];
        const renewal = renewalByCompany.get(env.company_id);
        const classification = classifyReadiness({
          version,
          gateBlocked: gate.blocked,
          linkedFixes,
          snapshotOverdue: env.snapshot_overdue,
        });

        return {
          environmentId: env.id,
          environmentName: env.name,
          companyId: env.company_id,
          companyName: env.company_name,
          productLabel,
          version,
          dependencyGate: gate.label,
          gateBlocked: gate.blocked,
          linkedFixes,
          renewalDays: daysUntil(renewal?.closeDate),
          renewalAmountCents: renewal?.amountCents ?? null,
          renewalCurrency: renewal?.currency ?? "USD",
          snapshotOverdue: env.snapshot_overdue,
          ...classification,
        };
      });

      return sortReadinessRows(rows);
    },
  );

  const allRows = board.data ?? [];
  const metrics = useMemo(() => {
    const eolRows = allRows.filter((row) => isEndOfLife(row.version));
    const eolArrCents = eolRows.reduce((sum, row) => sum + (row.renewalAmountCents ?? 0), 0);
    const gateBlocked = allRows.filter((row) => row.gateBlocked);
    const waitingFix = allRows.filter((row) => row.linkedFixes.length > 0);
    const readyRows = allRows.filter((row) => row.bucket === "ready");
    const primaryFixKey = waitingFix[0]?.linkedFixes[0]?.displayKey ?? "tracked fixes";
    const needsActionCount = allRows.filter((row) => matchesFilter(row.bucket, "needs_action")).length;
    return {
      eolCount: eolRows.length,
      eolArrLabel: eolArrCents > 0 ? `${formatCompactArr(eolArrCents)} ARR on older branch` : "No EOL renewals at risk",
      gateBlockedCount: gateBlocked.length,
      waitingFixCount: waitingFix.length,
      primaryFixKey,
      waitingSample: waitingFix.slice(0, 2).map((row) => row.companyName).join(", "),
      readyCount: readyRows.length,
      needsActionCount,
      waitingBucketCount: allRows.filter((row) => row.bucket === "waiting_fix").length,
    };
  }, [allRows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (!matchesFilter(row.bucket, filter)) return false;
      if (!q) return true;
      return (
        row.companyName.toLowerCase().includes(q) ||
        row.productLabel.toLowerCase().includes(q) ||
        row.dependencyGate.toLowerCase().includes(q) ||
        row.linkedFixes.some((fix) => fix.displayKey.toLowerCase().includes(q))
      );
    });
  }, [allRows, filter, search]);

  const isFullBleed = layoutMode === "full_bleed";

  return (
    <main
      className={
        isFullBleed
          ? "min-h-screen bg-gray-50 px-6 py-6 text-gray-900 sm:px-10"
          : "bg-white px-6 py-5 text-gray-900"
      }
    >
      <div className={isFullBleed ? "mx-auto max-w-6xl space-y-5" : "space-y-5"}>
        {pageSlot ? (
          <PageTitle
            title="Release Readiness Board"
            subtitle={`Example SDK app tracking ${CONFIG.productName} ${CONFIG.targetRelease} rollout across customer environments.`}
            annotation={`${allRows.length} production environments`}
            actions={
              <div className="flex items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <AppLink to={`?safe_mode=1`}>Built-in view</AppLink>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void board.refetch()}
                  disabled={board.isFetching}
                >
                  {board.isFetching ? "Refreshing..." : "Refresh"}
                </Button>
              </div>
            }
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Stamp hue="blue">EXAMPLE APP · {CONFIG.releaseLabel.toUpperCase()}</Stamp>
              <span className="font-mono text-xs text-gray-600">
                {CONFIG.productName} {CONFIG.targetRelease} rollout · @bondren/apps-sdk
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void board.refetch()}
              disabled={board.isFetching}
            >
              {board.isFetching ? "Refreshing..." : "Refresh"}
            </Button>
          </div>
        )}

        {/* Fleet KPI band */}
        <section
          aria-label="Release readiness summary"
          className="grid grid-cols-2 gap-3.5 md:grid-cols-4"
        >
          <div className="rounded-lg border border-gray-200 bg-gray-50/70 px-4 py-3.5">
            <p className="font-mono text-[11px] font-medium tracking-wider text-gray-600 uppercase">
              On EOL branch
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-red-700">
              {metrics.eolCount}
            </p>
            <p className="mt-1 text-xs text-gray-600">{metrics.eolArrLabel}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-gray-50/70 px-4 py-3.5">
            <p className="font-mono text-[11px] font-medium tracking-wider text-gray-600 uppercase">
              Dependency gates
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-amber-700">
              {metrics.gateBlockedCount}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              Needs K8s 1.28+ or Istio 1.21+
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-gray-50/70 px-4 py-3.5">
            <p className="font-mono text-[11px] font-medium tracking-wider text-gray-600 uppercase">
              Waiting on {metrics.primaryFixKey}
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-gray-900">
              {metrics.waitingFixCount}
            </p>
            <p className="mt-1 truncate text-xs text-gray-600">
              {metrics.waitingSample || "No open linked issues"}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-gray-50/70 px-4 py-3.5">
            <p className="font-mono text-[11px] font-medium tracking-wider text-gray-600 uppercase">
              Ready ({CONFIG.minReadyVersion}+)
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
              {metrics.readyCount}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              Verified production snapshots
            </p>
          </div>
        </section>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by readiness">
            <FilterChip pressed={filter === "all"} count={allRows.length} onClick={() => setFilter("all")}>
              All
            </FilterChip>
            <FilterChip
              pressed={filter === "needs_action"}
              count={metrics.needsActionCount}
              onClick={() => setFilter("needs_action")}
            >
              Needs upgrade
            </FilterChip>
            <FilterChip
              pressed={filter === "waiting_fix"}
              count={metrics.waitingBucketCount}
              onClick={() => setFilter("waiting_fix")}
            >
              Waiting on fix
            </FilterChip>
            <FilterChip
              pressed={filter === "ready"}
              count={metrics.readyCount}
              onClick={() => setFilter("ready")}
            >
              Ready
            </FilterChip>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Filter accounts, version, or fix..."
            className="w-64"
          />
        </div>

        {/* Customer environment ledger */}
        <Panel
          title="Production environments"
          count={visibleRows.length}
          annotation="Viewer-governed live API data"
        >
          {board.isPending ? (
            <div className="p-4">
              <SkeletonRows rows={5} />
            </div>
          ) : board.isError ? (
            <div className="p-4">
              <ErrorPlate
                message="Bondren could not load release readiness data."
                onRetry={() => void board.refetch()}
              />
            </div>
          ) : visibleRows.length === 0 ? (
            <EmptyState message="No production environments match the active filter." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50/70 font-mono text-[11px] tracking-wider text-gray-600 uppercase whitespace-nowrap">
                    <th className="px-3.5 py-2.5 font-medium">Customer</th>
                    <th className="px-3.5 py-2.5 font-medium">Version</th>
                    <th className="px-3.5 py-2.5 font-medium">Dependency gate</th>
                    <th className="px-3.5 py-2.5 font-medium">Linked fix</th>
                    <th className="px-3.5 py-2.5 font-medium">Renewal window</th>
                    <th className="px-3.5 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleRows.map((row) => {
                    const arr = formatCompactArr(row.renewalAmountCents, row.renewalCurrency);
                    const daysLabel =
                      row.renewalDays === null
                        ? "No open renewal"
                        : row.renewalDays < 0
                          ? `${Math.abs(row.renewalDays)}d overdue`
                          : `${row.renewalDays} days`;
                    return (
                      <tr key={row.environmentId} className="hover:bg-gray-50/60">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <AppLink
                            to={`/companies/${encodeURIComponent(row.companyId)}`}
                            className="font-medium text-gray-900 hover:text-blue-700 hover:underline"
                          >
                            {row.companyName}
                          </AppLink>
                          <div className="mt-0.5 font-mono text-[11px] text-gray-500">
                            {row.environmentName}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-xs text-gray-800 whitespace-nowrap">
                          {row.productLabel}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-gray-700 whitespace-nowrap">
                          {row.dependencyGate}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-xs text-gray-800 whitespace-nowrap">
                          {row.linkedFixes.length > 0
                            ? row.linkedFixes.map((fix) => fix.displayKey).join(", ")
                            : "None"}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-xs tabular-nums text-gray-700 whitespace-nowrap">
                          {arr ? `${daysLabel} · ${arr}` : daysLabel}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <Stamp hue={row.statusHue}>{row.statusLabel}</Stamp>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <footer className="flex flex-wrap items-center justify-between gap-2 pt-1 pb-2 font-mono text-[11px] text-gray-500">
          <span>
            Source: github.com/bondrenai/bondren-app-examples/apps/release-readiness-board
          </span>
          <span>Live data via Bondren MessagePort bridge</span>
        </footer>
      </div>
    </main>
  );
}
