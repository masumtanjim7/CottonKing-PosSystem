import ModulePlaceholder from "@/components/layout/ModulePlaceholder";

export default function StaffPage() {
  return (
    <ModulePlaceholder
      title="Staff & Attendance"
      description="Manage staff roles, branch assignments, quick-switch POS PINs, and daily staff check-in/check-out attendance logs."
      apiEndpoint="/api/v1/core/staff/"
    />
  );
}
