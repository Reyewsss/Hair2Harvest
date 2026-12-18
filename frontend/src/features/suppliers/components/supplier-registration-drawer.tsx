import { Drawer } from "./drawer";
import { SupplierForm } from "./supplier-form";

export function SupplierRegistrationDrawer({
  open,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (formData: FormData) => Promise<void>;
}) {
  return (
    <Drawer
      open={open}
      title="Register new shop"
      description="Admin registration — verified on submit."
      onClose={onClose}
    >
      <SupplierForm onSubmit={onSubmit} onCancel={onClose} busy={busy} />
    </Drawer>
  );
}
