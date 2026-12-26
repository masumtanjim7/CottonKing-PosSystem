import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function AccountingPage() {
  return (
    <ModulePlaceholder
      title="Accounting & Financial Reports"
      description="Inspect the Chart of Accounts, post balanced manual journal entries, and generate Trial Balance and Profit & Loss statements."
      apiEndpoint="/api/v1/accounting/journals/"
    />
  );
}
