import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function ProductsPage() {
  return (
    <ModulePlaceholder
      title="Products & Variants"
      description="Manage CottonKing categories, units of measure, products, SKUs, EAN-13 barcodes, and retail/wholesale pricing."
      apiEndpoint="/api/v1/catalog/products/"
    />
  );
}
