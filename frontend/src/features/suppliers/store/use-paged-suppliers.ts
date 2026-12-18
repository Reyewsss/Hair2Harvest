import { useEffect, useState } from "react";
import { suppliersApi } from "../suppliers-api";
import type { Supplier } from "../data/suppliers-data";

export type PagedSuppliersParams = {
  category: string;
  page: number;
  limit: number;
  search: string;
  frequency: string;
  barangay: string;
};

/** Server-side list for Contributor pages; never loads the whole collection. */
export function usePagedSuppliers(params: PagedSuppliersParams) {
  const [state, setState] = useState<{
    suppliers: Supplier[];
    total: number;
    loading: boolean;
  }>({ suppliers: [], total: 0, loading: true });

  const { category, page, limit, search, frequency, barangay } = params;

  useEffect(() => {
    let active = true;
    setState((prev) => ({ ...prev, loading: true }));
    suppliersApi
      .listPaged({ category, page, limit, search, frequency, barangay })
      .then((result) => {
        if (!active) return;
        setState({ ...result, loading: false });
      })
      .catch((error) => {
        console.error("Couldn't load shops:", error);
        if (active) setState({ suppliers: [], total: 0, loading: false });
      });
    return () => {
      active = false;
    };
  }, [category, page, limit, search, frequency, barangay]);

  useEffect(() => {
    const reload = () => {
      suppliersApi
        .listPaged({ category, page, limit, search, frequency, barangay })
        .then((result) => setState({ ...result, loading: false }))
        .catch(console.error);
    };
    window.addEventListener("suppliers:changed", reload);
    return () => window.removeEventListener("suppliers:changed", reload);
  }, [category, page, limit, search, frequency, barangay]);

  return state;
}
