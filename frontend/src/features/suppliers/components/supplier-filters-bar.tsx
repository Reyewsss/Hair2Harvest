import { Search } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/shared/ui/input-group";
import { frequencyOptions, type PickupFrequency } from "../data/suppliers-data";
import { FilterDropdown, SegmentedTabs } from "./supplier-shared";

export type FrequencyFilter = "all" | PickupFrequency;
export type View = "list" | "map";

const viewOptions: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];

export function SupplierFiltersBar({
  search,
  onSearchChange,
  frequency,
  onFrequencyChange,
  view,
  onViewChange,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  frequency: FrequencyFilter;
  onFrequencyChange: (value: FrequencyFilter) => void;
  view: View;
  onViewChange: (value: View) => void;
}) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <InputGroup className="h-11 w-full border-none bg-secondary px-3 py-1 xl:max-w-sm">
        <InputGroupAddon className="pl-0">
          <Search className="size-3.5 text-input-addon-foreground" />
        </InputGroupAddon>
        <InputGroupInput
          className="h-full p-0 px-1.5!"
          aria-label="Search shops"
          placeholder="Search by shop, owner, or street..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </InputGroup>
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <FilterDropdown<FrequencyFilter>
          value={frequency}
          onChange={onFrequencyChange}
          options={[
            { value: "all", label: "All frequencies" },
            ...frequencyOptions,
          ]}
        />
        <SegmentedTabs value={view} onChange={onViewChange} options={viewOptions} />
      </div>
    </div>
  );
}
