// Server data shared by the Reports overview and the individual report pages.
import { useCallback, useEffect, useState } from "react";
import { clearApiCache, errorMessage } from "@/lib/api";
import { inventoryApi } from "@/features/inventory/inventory-api";
import { pickupsApi, suppliersApi } from "@/features/suppliers/suppliers-api";
import { reportsApi, type SensorReportResponse } from "./reports-api";

export interface ReportsDataErrors {
  pickups?: string;
  logs?: string;
  suppliers?: string;
  stock?: string;
}

/** Pickups (all scopes), inventory logs, suppliers, and stock on hand. */
export function useReportsData() {
  const [state, setState] = useState({
    pickups: [] as any[],
    logs: [] as any[],
    suppliers: [] as any[],
    stock: 0,
  });
  const [errors, setErrors] = useState<ReportsDataErrors>({});
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async (force = false) => {
    if (force) clearApiCache(); // Refresh always asks the server
    setLoading(true);
    setErrors({});
    try {
      const [active, past, archived, logs, suppliers, stock] = await Promise.allSettled([
        pickupsApi.getOldSchedule("", "active"),
        pickupsApi.getOldSchedule("", "past"),
        pickupsApi.getOldSchedule("", "archived"),
        inventoryApi.listLogs(),
        suppliersApi.list(),
        inventoryApi.stock(),
      ]);

      const pickups: any[] = [];
      const seen = new Set<string>();
      let pickupError = "";
      for (const result of [active, past, archived]) {
        if (result.status === "fulfilled") {
          for (const pickup of result.value.pickups ?? []) {
            if (seen.has(pickup._id)) continue;
            seen.add(pickup._id);
            pickups.push(pickup);
          }
        } else if (!pickupError) {
          pickupError = errorMessage(result.reason);
        }
      }

      const nextErrors: ReportsDataErrors = {};
      if (pickupError) nextErrors.pickups = pickupError;
      if (logs.status === "rejected") nextErrors.logs = errorMessage(logs.reason);
      if (suppliers.status === "rejected") nextErrors.suppliers = errorMessage(suppliers.reason);
      if (stock.status === "rejected") nextErrors.stock = errorMessage(stock.reason);

      setState({
        pickups,
        logs: logs.status === "fulfilled" ? (logs.value ?? []) : [],
        suppliers: suppliers.status === "fulfilled" ? suppliers.value : [],
        stock: stock.status === "fulfilled" ? stock.value : 0,
      });
      setErrors(nextErrors);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, errors, loading, loaded, reload: () => load(true) };
}

/** ESP32 compost readings for a date range; only fetches when `enabled` is true. */
export function useSensorReport(from: string, to: string, enabled = true) {
  const [data, setData] = useState<SensorReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (force = false) => {
      if (!enabled) return;
      if (force) clearApiCache();
      setLoading(true);
      setError("");
      try {
        setData(await reportsApi.sensors({ from, to }));
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [enabled, from, to],
  );

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setError("");
      return;
    }
    void load();
  }, [enabled, load]);

  return {
    data,
    readings: data?.readings ?? [],
    total: data?.total ?? 0,
    truncated: data?.truncated ?? false,
    loading,
    error,
    reload: () => load(true),
  };
}
