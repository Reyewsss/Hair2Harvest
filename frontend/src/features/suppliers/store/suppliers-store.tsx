import { useSyncExternalStore, useEffect, useMemo, useState } from "react";
import { suppliersApi } from "../suppliers-api";
import type { Supplier } from "../data/suppliers-data";

let suppliers: Supplier[] = [];
let loadedOnce = false; // after the first load, pages show the list at once and refresh behind it
const listeners = new Set<() => void>();

const setSuppliers = (newList: Supplier[]) => {
  suppliers = newList;
  listeners.forEach((l) => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => suppliers;

export function useSuppliers() {
  const list = useSyncExternalStore(subscribe, getSnapshot);
  const [loading, setLoading] = useState(!loadedOnce);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let mounted = true;
    suppliersApi
      .list()
      .then((data) => {
        if (mounted) setSuppliers(data);
      })
      .catch(console.error)
      .finally(() => {
        loadedOnce = true;
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Most screens only want live shops; allSuppliers is for naming shops in old records.
  const active = useMemo(() => list.filter((s) => !s.archivedAt), [list]);
  const archived = useMemo(() => list.filter((s) => s.archivedAt), [list]);

  // 👇 NEW: pull fresh data from the server
  const refresh = async () => {
    setRefreshing(true);
    try {
      const data = await suppliersApi.list();
      setSuppliers(data);
    } finally {
      setRefreshing(false);
    }
  };

  const addSupplier = async (formData: FormData) => {
    const newSupplier = await suppliersApi.create(formData);
    setSuppliers([newSupplier, ...suppliers]);
    return newSupplier.id;
  };

  const updateSupplier = async (id: string, formData: FormData) => {
    const updated = await suppliersApi.update(id, formData);
    setSuppliers(suppliers.map((s) => (s.id === id ? updated : s)));
  };

  const deleteSupplier = async (id: string) => {
    await suppliersApi.delete(id);
    setSuppliers(suppliers.filter((s) => s.id !== id));
  };

  const archiveSupplier = async (id: string) => {
    const { supplier, archivedPickups } = await suppliersApi.archive(id);
    setSuppliers(suppliers.map((s) => (s.id === id ? supplier : s)));
    return archivedPickups;
  };

  const restoreSupplier = async (id: string) => {
    const restored = await suppliersApi.restore(id);
    setSuppliers(suppliers.map((s) => (s.id === id ? restored : s)));
  };

  // 👇 NEW: approve / reject
  const reviewSupplier = async (
    id: string,
    status: "approved" | "rejected",
    remarks?: string,
  ) => {
    const updated = await suppliersApi.review(id, status, remarks);
    setSuppliers(suppliers.map((s) => (s.id === id ? updated : s)));
    return updated;
  };

  const setHairType = (id: string, hairType: Supplier["hairType"]) => {
    setSuppliers(suppliers.map((s) => (s.id === id ? { ...s, hairType } : s)));
  };

  const logPickup = (id: string, input: any) => {
    setSuppliers(
      suppliers.map((s) => {
        if (s.id !== id) return s;
        const newPickup = { id: `H-${Date.now()}`, ...input };
        return { ...s, history: [newPickup, ...s.history] };
      }),
    );
  };

  const sendReminder = async (id: string, message: string) => {
    await suppliersApi.sendReminder(id, message);
    setSuppliers(
      suppliers.map((s) =>
        s.id === id
          ? { ...s, lastReminder: { at: new Date().toISOString(), message } }
          : s,
      ),
    );
  };

  return {
    suppliers: active,
    archivedSuppliers: archived,
    allSuppliers: list,
    loading,
    refreshing,
    refresh, // 👈 new
    addSupplier,
    updateSupplier,
    archiveSupplier,
    restoreSupplier,
    deleteSupplier,
    reviewSupplier, // 👈 new
    setHairType,
    logPickup,
    sendReminder,
  };
}
