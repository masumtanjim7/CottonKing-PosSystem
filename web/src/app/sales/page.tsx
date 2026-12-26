import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function SalesPage() {
  return (
    <ModulePlaceholder
      title="Sales & Returns"
      description="Review completed POS invoices, process customer refunds/exchanges, void invoices, and audit offline sync discrepancies."
      apiEndpoint="/api/v1/transactions/sales/"
    />
  );
}
