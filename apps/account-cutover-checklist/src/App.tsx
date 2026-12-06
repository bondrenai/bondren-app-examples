import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Checkbox,
  EmptyState,
  ErrorPlate,
  Input,
  Panel,
  PanelBody,
  Select,
  SkeletonRows,
  Stamp,
  useAccess,
  useAppMutation,
  useAppQuery,
  useBondren,
  useHostTitle,
  useLiveEvent,
  useRecord,
  type components,
} from "@bondren/apps-sdk";

type Task = components["schemas"]["TaskResponse"];

const DEFAULT_CHECKLIST_STEPS = [
  "Verify Kubernetes and ingress versions against release matrix",
  "Capture pre-upgrade production snapshot and backup",
  "Run staging node-drain failover check",
  "Confirm customer maintenance window and rollback owner",
];

export function App() {
  const bondren = useBondren();
  const record = useRecord();
  const access = useAccess();
  const queryClient = useQueryClient();
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [newStep, setNewStep] = useState("");

  useHostTitle("Account Cutover Checklist");

  const pinnedCompanyId =
    record?.kind === "company" ? record.id : (record?.companyId ?? undefined);

  const companies = useAppQuery(
    ["cutover", "companies"],
    async (api) => {
      const { data, error } = await api.GET("/companies", {
        params: { query: { limit: 30, sort: "name" } },
      });
      if (error) throw new Error("Could not load accounts.");
      return data?.items ?? [];
    },
    { enabled: !pinnedCompanyId },
  );

  const companyId = pinnedCompanyId ?? (selectedCompanyId || companies.data?.[0]?.id || "");

  const company = useAppQuery(
    ["cutover", "company", companyId],
    async (api) => {
      const { data, error } = await api.GET("/companies/{id}", {
        params: { path: { id: companyId } },
      });
      if (error) throw new Error("Could not load account details.");
      return data;
    },
    { enabled: Boolean(companyId) },
  );

  const environments = useAppQuery(
    ["cutover", "environments", companyId],
    async (api) => {
      const { data, error } = await api.GET("/environments", {
        params: { query: { company_id: companyId, limit: 15 } },
      });
      if (error) throw new Error("Could not load environments.");
      return data?.items ?? [];
    },
    { enabled: Boolean(companyId) },
  );

  const tasks = useAppQuery(
    ["cutover", "tasks", companyId],
    async (api) => {
      const { data, error } = await api.GET("/tasks", {
        params: { query: { company_ids: companyId, limit: 50 } },
      });
      if (error) throw new Error("Could not load account tasks.");
      return data?.items ?? [];
    },
    { enabled: Boolean(companyId) },
  );

  useLiveEvent(() => {
    void queryClient.invalidateQueries({ queryKey: ["cutover", "tasks", companyId] });
  }, ["task"]);

  const createTask = useAppMutation<Task, Error, string>(
    async (api, title) => {
      const { data, error } = await api.POST("/tasks", {
        body: {
          title,
          company_id: companyId,
          status: "open",
          priority: "medium",
          responsible_party: "vendor",
        },
      });
      if (error || !data) throw new Error("Could not create checklist task.");
      return data;
    },
    {
      onSuccess: () => {
        setNewStep("");
        void queryClient.invalidateQueries({ queryKey: ["cutover", "tasks", companyId] });
        bondren.toast("info", "Checklist step added.");
      },
      onError: (err) => bondren.toast("error", err.message),
    },
  );

  const toggleTask = useAppMutation<Task, Error, Task>(
    async (api, task) => {
      const nextStatus = task.status === "done" ? "open" : "done";
      const { data, error } = await api.PUT("/tasks/{id}", {
        params: { path: { id: task.id } },
        body: {
          title: task.title,
          company_id: task.company_id ?? companyId,
          description: task.description ?? undefined,
          due_at: task.due_at ?? undefined,
          priority: (task.priority as "low" | "medium" | "high") ?? "medium",
          status: nextStatus,
        },
      });
      if (error || !data) throw new Error("Could not update task status.");
      return data;
    },
    {
      onSuccess: (updated) => {
        void queryClient.invalidateQueries({ queryKey: ["cutover", "tasks", companyId] });
        bondren.toast(
          "info",
          updated.status === "done" ? "Marked step complete." : "Reopened checklist step.",
        );
      },
      onError: (err) => bondren.toast("error", err.message),
    },
  );

  const canWriteTasks = access.can("task:write");
  const items = tasks.data ?? [];
  const completed = items.filter((item) => item.status === "done").length;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newStep.trim();
    if (!trimmed || !companyId) return;
    createTask.mutate(trimmed);
  }

  return (
    <main className="bg-white px-6 py-5 text-gray-900">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Stamp hue="blue">EXAMPLE APP · RECORD TAB</Stamp>
            <span className="text-sm font-medium text-gray-900">
              {company.data?.name ?? "Select an account"}
            </span>
            <span className="font-mono text-xs text-gray-500">
              {completed}/{items.length} done
            </span>
          </div>
          {!pinnedCompanyId && (
            <Select
              aria-label="Account"
              value={companyId}
              onChange={(event) => setSelectedCompanyId(event.target.value)}
              className="w-60"
            >
              {(companies.data ?? []).map((acct) => (
                <option key={acct.id} value={acct.id}>
                  {acct.name}
                </option>
              ))}
            </Select>
          )}
        </div>

        {(environments.data ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {(environments.data ?? []).map((env) => (
              <span
                key={env.id}
                className="inline-flex items-center gap-2 rounded border border-gray-200 bg-gray-50 px-2.5 py-1 font-mono text-xs text-gray-700"
              >
                <span>{env.name}</span>
                {env.snapshot_overdue && <Stamp hue="amber">STALE</Stamp>}
              </span>
            ))}
          </div>
        )}

        <Panel
          title="BYOC cutover checklist"
          count={`${completed}/${items.length}`}
          actions={
            canWriteTasks && items.length === 0 ? (
              <Button
                size="sm"
                variant="outline"
                disabled={createTask.isPending}
                onClick={() => {
                  for (const step of DEFAULT_CHECKLIST_STEPS) {
                    createTask.mutate(step);
                  }
                }}
              >
                Seed starter steps
              </Button>
            ) : undefined
          }
        >
          {tasks.isPending ? (
            <PanelBody>
              <SkeletonRows rows={4} />
            </PanelBody>
          ) : tasks.isError ? (
            <PanelBody>
              <ErrorPlate
                message="Could not load tasks for this account."
                onRetry={() => void tasks.refetch()}
              />
            </PanelBody>
          ) : items.length === 0 ? (
            <EmptyState message="No cutover tasks recorded for this account yet." />
          ) : (
            <ul className="divide-y divide-gray-100">
              {items.map((task) => {
                const isDone = task.status === "done";
                return (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-gray-50/60"
                  >
                    <label className="flex min-w-0 cursor-pointer items-center gap-3">
                      <Checkbox
                        checked={isDone}
                        disabled={!canWriteTasks || toggleTask.isPending}
                        onChange={() => toggleTask.mutate(task)}
                      />
                      <span
                        className={
                          isDone
                            ? "truncate text-sm text-gray-400 line-through"
                            : "truncate text-sm text-gray-900"
                        }
                      >
                        {task.title}
                      </span>
                    </label>
                    <div className="flex shrink-0 items-center gap-2">
                      {task.assignee_name && (
                        <span className="text-xs text-gray-500">{task.assignee_name}</span>
                      )}
                      <Stamp hue={isDone ? "green" : task.priority === "high" ? "amber" : "gray"}>
                        {isDone ? "DONE" : task.status.replaceAll("_", " ").toUpperCase()}
                      </Stamp>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {canWriteTasks && (
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-t border-gray-200 bg-gray-50/70 px-4 py-3"
            >
              <Input
                value={newStep}
                onChange={(event) => setNewStep(event.target.value)}
                placeholder="Add a cutover verification step..."
                className="flex-1 bg-white"
              />
              <Button type="submit" size="sm" disabled={!newStep.trim() || createTask.isPending}>
                Add step
              </Button>
            </form>
          )}
        </Panel>
      </div>
    </main>
  );
}
