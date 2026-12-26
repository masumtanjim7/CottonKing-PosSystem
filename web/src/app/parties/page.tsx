import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function PartiesPage() {
  return (
    <ModulePlaceholder
      title="Customers & Vendors"
      description="Manage walk-in, regular, wholesale, and VIP customer groups, loyalty points, credit balances, and supplier accounts."
      apiEndpoint="/api/v1/parties/customers/"
    />
  );
}
