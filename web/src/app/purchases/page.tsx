import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function PurchasesPage() {
  return (
    <ModulePlaceholder
      title="Purchases & Receiving"
      description="Create draft purchase orders from textile vendors, receive shipments into warehouse stock, and track vendor payment status."
      apiEndpoint="/api/v1/transactions/purchases/"
    />
  );
}
