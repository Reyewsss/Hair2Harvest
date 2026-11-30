import { useId, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { Button } from "@/shared/ui/button";

const ALLOWED = ["application/pdf", "image/jpeg", "image/png"];
const MAX_BYTES = 5 * 1024 * 1024;

/** Dashed drop-box for the optional staff ID, styled like the consent upload in Add shop. */
export function IdUpload({
  file,
  onChange,
  hint,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  hint?: string;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [error, setError] = useState("");

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (!ALLOWED.includes(picked.type)) {
      setError("Please upload a PDF, JPG or PNG file.");
    } else if (picked.size > MAX_BYTES) {
      setError("The file is too large. The limit is 5 MB.");
    } else {
      setError("");
      onChange(picked);
    }
    if (inputRef.current) inputRef.current.value = ""; // lets the same file be picked again
  };

  return (
    <div className="rounded-lg border-2 border-dashed border-border p-4 text-center">
      <Upload className="mx-auto mb-2 size-6 text-muted-foreground" />
      <p className="mb-1 text-sm font-medium">Upload the staff ID</p>
      <p className="mb-3 text-xs font-normal text-muted-foreground">
        {hint ?? "Optional. PDF, JPG or PNG, up to 5 MB. Only account managers can view it."}
      </p>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {file ? (
        <div className="flex items-center justify-center gap-2 rounded-md bg-success/10 px-3 py-2 text-sm text-success">
          <FileText className="size-4 shrink-0" />
          <span className="max-w-[200px] truncate">{file.name}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-2 text-destructive hover:underline"
          >
            Remove
          </button>
        </div>
      ) : (
        <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()}>
          Choose File
        </Button>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-xs font-normal text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
