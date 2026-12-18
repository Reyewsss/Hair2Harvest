import { useEffect, useState } from "react";
import { suppliersApi } from "../suppliers-api";

/** Live per-category counts for the Contributor sidebar badges. */
export function useSupplierCounts() {
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    const load = () =>
      suppliersApi
        .counts()
        .then((result) => {
          if (active) setCounts(result);
        })
        .catch(console.error);
    void load();
    window.addEventListener("suppliers:changed", load);
    return () => {
      active = false;
      window.removeEventListener("suppliers:changed", load);
    };
  }, []);

  return counts;
}
