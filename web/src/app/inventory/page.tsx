import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function InventoryPage() {
  return (
    <ModulePlaceholder
      title="Inventory & Stock Transfers"
      description="Track real-time multi-branch stock levels, low-stock alerts, immutable movement ledgers, and warehouse-to-outlet stock transfers."
      apiEndpoint="/api/v1/inventory/branch-stock/"
    />
  );
}
