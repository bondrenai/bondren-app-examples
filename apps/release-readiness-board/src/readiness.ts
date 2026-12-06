import type { StampHue } from "@bondren/apps-sdk";

export type ReadinessBucket = "action_required" | "upgrade_blocked" | "waiting_fix" | "ready";

export interface LinkedFixSummary {
  displayKey: string;
  targetRelease: string | null;
  status: string;
}

export interface ReadinessRow {
  environmentId: string;
  environmentName: string;
  companyId: string;
  companyName: string;
  productLabel: string;
  version: string | null;
  dependencyGate: string;
  gateBlocked: boolean;
  linkedFixes: LinkedFixSummary[];
  renewalDays: number | null;
  renewalAmountCents: number | null;
  renewalCurrency: string;
  snapshotOverdue: boolean;
  bucket: ReadinessBucket;
  statusLabel: string;
  statusHue: StampHue;
}

export const CONFIG = {
  productName: (import.meta.env.VITE_PRODUCT_NAME as string | undefined) || "Tarn Mesh",
  targetRelease: (import.meta.env.VITE_TARGET_RELEASE as string | undefined) || "2.6.3",
  minSupportedMinor: (import.meta.env.VITE_MIN_SUPPORTED_MINOR as string | undefined) || "2.5",
  minReadyVersion: (import.meta.env.VITE_MIN_READY_VERSION as string | undefined) || "2.6.2",
  releaseLabel: (import.meta.env.VITE_APP_RELEASE_LABEL as string | undefined) || "v1",
};

function parseSemver(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const match = raw.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function isEndOfLife(version: string | null): boolean {
  if (!version) return false;
  return compareSemver(version, `${CONFIG.minSupportedMinor}.0`) < 0;
}

export function evaluateDependencyGate(
  facets: Array<{ key: string; value: string }>,
): { label: string; blocked: boolean } {
  const map = new Map<string, string>();
  for (const facet of facets) {
    const k = facet.key.trim().toLowerCase();
    if (!map.has(k) && facet.value.trim()) {
      map.set(k, facet.value.trim());
    }
  }
  const customGate = map.get("dependency_gate") ?? map.get("upgrade_gate");
  if (customGate) {
    const blocked = /needs|blocked|eol|air-gapped/i.test(customGate) && !/compatible|ready/i.test(customGate);
    return { label: customGate, blocked };
  }
  const istio = map.get("istio") ?? map.get("istio_version");
  if (istio && compareSemver(istio, "1.21.0") < 0) {
    return { label: `Istio ${istio} (needs 1.21+)`, blocked: true };
  }
  const k8s = map.get("kubernetes") ?? map.get("k8s_version") ?? map.get("eks_version");
  const mode = map.get("deployment_mode") ?? map.get("topology");
  if (k8s && compareSemver(k8s, "1.28.0") < 0) {
    const prefix = mode ? `${mode} K8s` : "K8s";
    return { label: `${prefix} ${k8s} (needs 1.28+)`, blocked: true };
  }
  if (k8s) {
    const prefix = mode ? `${mode} ` : "K8s ";
    return { label: `${prefix}${k8s} (compatible)`, blocked: false };
  }
  if (mode) {
    return { label: `${mode} (verified)`, blocked: false };
  }
  return { label: "No gate recorded", blocked: false };
}

export function classifyReadiness(args: {
  version: string | null;
  gateBlocked: boolean;
  linkedFixes: LinkedFixSummary[];
  snapshotOverdue: boolean;
}): { bucket: ReadinessBucket; statusLabel: string; statusHue: StampHue } {
  const eol = isEndOfLife(args.version);
  const ready = args.version !== null && compareSemver(args.version, CONFIG.minReadyVersion) >= 0;
  const primaryFix = args.linkedFixes[0];

  if (args.gateBlocked && eol) {
    return { bucket: "upgrade_blocked", statusLabel: "UPGRADE BLOCKED", statusHue: "red" };
  }
  if (eol || args.gateBlocked) {
    return { bucket: "action_required", statusLabel: "ACTION REQUIRED", statusHue: "red" };
  }
  if (primaryFix) {
    const label = primaryFix.targetRelease ? `WAITING ON ${primaryFix.targetRelease}` : "WAITING ON FIX";
    return { bucket: "waiting_fix", statusLabel: label, statusHue: "amber" };
  }
  if (args.snapshotOverdue) {
    return { bucket: "action_required", statusLabel: "STALE SNAPSHOT", statusHue: "amber" };
  }
  if (ready) {
    return { bucket: "ready", statusLabel: "READY", statusHue: "green" };
  }
  return { bucket: "waiting_fix", statusLabel: `PLAN ${CONFIG.targetRelease}`, statusHue: "blue" };
}

export function daysUntil(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return null;
  const diffMs = target.getTime() - Date.now();
  return Math.round(diffMs / 86_400_000);
}

export function formatCompactArr(cents: number | null | undefined, currency = "USD"): string {
  if (cents == null || !Number.isFinite(cents)) return "";
  const dollars = cents / 100;
  if (dollars >= 1_000_000) {
    return `${currency === "USD" ? "$" : `${currency} `}${(dollars / 1_000_000).toFixed(2)}M`;
  }
  if (dollars >= 1_000) {
    return `${currency === "USD" ? "$" : `${currency} `}${Math.round(dollars / 1_000)}k`;
  }
  return `${currency === "USD" ? "$" : `${currency} `}${Math.round(dollars)}`;
}

const BUCKET_PRIORITY: Record<ReadinessBucket, number> = {
  upgrade_blocked: 0,
  action_required: 1,
  waiting_fix: 2,
  ready: 3,
};

export function sortReadinessRows(rows: ReadinessRow[]): ReadinessRow[] {
  return [...rows].sort((a, b) => {
    const byBucket = BUCKET_PRIORITY[a.bucket] - BUCKET_PRIORITY[b.bucket];
    if (byBucket !== 0) return byBucket;
    const da = a.renewalDays ?? 9_999;
    const db = b.renewalDays ?? 9_999;
    if (da !== db) return da - db;
    return a.companyName.localeCompare(b.companyName);
  });
}
