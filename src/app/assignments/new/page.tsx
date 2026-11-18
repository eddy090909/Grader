import AssignmentEditor from "@/components/AssignmentEditor";

export default function NewAssignmentPage() {
  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">New assignment</h1>
      <AssignmentEditor canEdit />
    </div>
  );
}
