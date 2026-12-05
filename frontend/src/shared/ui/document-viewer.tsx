// Shows a private PDF or image in a dialog instead of a new tab.
// It has its own overlay (not openModal) so it can sit on top of a dialog that is already open.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Loader2, X } from "lucide-react";

type Loaded = { url: string; type: string };

/** Loads a private file with the session cookie into memory (the server won't let another origin frame it). */
function useDocument(src: string) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    fetch(src, { credentials: "include", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(data?.message ?? "Couldn't open the file.");
        }
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        setFile({ url: objectUrl, type: blob.type });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof TypeError ? "Can't reach the server." : e.message);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  return { file, error };
}

/** The file itself, or a spinner / error while there's nothing to show. */
function DocumentBody({ title, file, error, compact }: { title: string; file: Loaded | null; error: string; compact?: boolean }) {
  const height = compact ? "h-64" : "h-[72vh]";
  return (
    <div className={`flex items-center justify-center overflow-auto rounded-lg bg-secondary/60 ${compact ? "min-h-40" : "min-h-64"}`}>
      {error ? (
        <p role="alert" className="p-6 text-center text-sm text-destructive">
          {error}
        </p>
      ) : !file ? (
        <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading" />
      ) : file.type.startsWith("application/pdf") ? (
        <iframe src={file.url} title={title} className={`${height} w-full`} />
      ) : file.type === "image/jpeg" || file.type === "image/png" ? (
        <img src={file.url} alt={title} className={`${compact ? "max-h-64" : "max-h-[72vh]"} max-w-full object-contain`} />
      ) : (
        <p className="p-6 text-center text-sm text-muted-foreground">This file type can't be previewed. Use Download.</p>
      )}
    </div>
  );
}

/** Shows the file at `src` inside the page. */
export function DocumentPreview({ title, src }: { title: string; src: string }) {
  const { file, error } = useDocument(src);
  return <DocumentBody title={title} file={file} error={error} compact />;
}

function DocumentDialog({ title, src, fileName, onClose }: { title: string; src: string; fileName: string; onClose: () => void }) {
  const { file, error } = useDocument(src);

  // Escape closes only this viewer, not the dialog underneath.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const isPdf = file?.type.startsWith("application/pdf");
  const extension = isPdf ? "pdf" : file?.type === "image/png" ? "png" : "jpg";

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate text-lg font-semibold">{title}</h2>
          <div className="flex shrink-0 items-center gap-1">
            {file ? (
              <a
                href={file.url}
                download={`${fileName}.${extension}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-primary hover:bg-primary/10"
              >
                <Download className="size-4" /> Download
              </a>
            ) : null}
            <button
              type="button"
              autoFocus
              onClick={onClose}
              aria-label="Close"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <DocumentBody title={title} file={file} error={error} />
        {isPdf ? <p className="text-xs text-muted-foreground">If the PDF doesn't appear (common on phones), use Download.</p> : null}
      </div>
    </div>,
    document.body,
  );
}

/** A link-styled button that opens the file at `src` in a viewer. */
export function DocumentViewButton({
  title,
  src,
  fileName,
  className,
  children,
}: {
  title: string;
  src: string;
  fileName: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {open ? <DocumentDialog title={title} src={src} fileName={fileName} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
