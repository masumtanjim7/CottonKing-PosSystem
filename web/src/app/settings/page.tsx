import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function SettingsPage() {
  return (
    <ModulePlaceholder
      title="Business Settings"
      description="Configure CottonKing company profile, BDT currency, default VAT rate, BIN/TIN registration, and thermal receipt headers/footers."
      apiEndpoint="/api/v1/core/settings/"
    />
  );
}
