import { Check, Copy, FileCode2, Upload, X } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";

interface FileDropzoneProps {
  accept: string;
  title: string;
  subtitle: string;
  fileInfo: { name: string; sizeBytes: number } | null;
  onFile: (file: File) => void;
  onClear: () => void;
  disabled?: boolean;
  errorText?: string | null;
  copyCommand?: string | null;
}

export function FileDropzone({
  accept,
  title,
  subtitle,
  fileInfo,
  onFile,
  onClear,
  disabled,
  errorText,
  copyCommand,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onFile(f);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };

  const copyCmd = async () => {
    if (!copyCommand) return;
    await navigator.clipboard.writeText(copyCommand);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {!fileInfo ? (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          className={`dropzone ${dragging ? "dragging" : ""} ${disabled ? "disabled" : ""}`}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => {
            if (!disabled && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <Upload size={22} color="var(--accent)" />
          <div className="dropzone-title">{title}</div>
          <div className="dropzone-sub">{subtitle}</div>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            onChange={handleChange}
            disabled={disabled}
            style={{ display: "none" }}
          />
        </div>
      ) : (
        <div className="file-pill">
          <div className="row-wrap" style={{ gap: 8 }}>
            <FileCode2 size={16} color="var(--green-bright)" />
            <span>
              <strong>{fileInfo.name}</strong> ({(fileInfo.sizeBytes / 1024).toFixed(1)} KiB)
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClear}
            disabled={disabled}
            aria-label="Remove selected file"
          >
            <X size={14} /> Replace
          </button>
        </div>
      )}

      {errorText && (
        <div className="alert error">
          <div>{errorText}</div>
          {copyCommand && (
            <div className="row-wrap" style={{ justifyContent: "space-between", marginTop: 4 }}>
              <code className="code-inline" style={{ wordBreak: "break-all" }}>
                {copyCommand}
              </code>
              <button type="button" className="btn btn-sm" onClick={copyCmd}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copied" : "Copy Command"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
