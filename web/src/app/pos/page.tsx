import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function PosTerminalPage() {
  return (
    <ModulePlaceholder
      title="POS Terminal"
      description="High-speed barcode checkout, multi-payment split tenders (Cash, Card, bKash, Nagad, Rocket), shift management, and offline IndexedDB sync."
      apiEndpoint="/api/v1/transactions/sales/"
    />
  );
}
