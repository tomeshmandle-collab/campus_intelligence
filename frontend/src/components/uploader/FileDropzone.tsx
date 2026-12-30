import React, { useId, useRef, useState } from 'react';

/** Default maximum PDF upload size: 10 MB (matches backend MAX_UPLOAD_SIZE_BYTES = 10485760). */
export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024;

const PDF_MAGIC_HEADER = '%PDF-';

export interface FileDropzoneProps {
  /** Currently selected file when used as a controlled component. */
  selectedFile?: File | null;
  /** Called with the validated PDF file on selection, or `null` when removed. */
  onFileSelect?: (file: File | null) => void;
  /** Called when client-side validation rejects a dropped or picked file. */
  onValidationError?: (message: string) => void;
  /** Optional external error message (e.g. from backend upload rejection). */
  error?: string | null;
  /** Disables drag-and-drop, file picking, and the Remove button. */
  disabled?: boolean;
  /** Maximum allowed file size in bytes. Defaults to 10 MB. */
  maxSizeBytes?: number;
  /** Optional id for the hidden file input element. */
  id?: string;
  /** Optional extra CSS classes for the outer container. */
  className?: string;
}

/**
 * Format a byte count into KB or MB for display.
 */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMaxSizeLabel(maxSizeBytes: number): string {
  if (maxSizeBytes % (1024 * 1024) === 0) {
    return `${maxSizeBytes / (1024 * 1024)} MB`;
  }
  return formatFileSize(maxSizeBytes);
}

/**
 * Strictly validate that a file is a non-empty PDF (extension, MIME type when present,
 * and `%PDF-` header signature) and within the configured size limit.
 * Returns an error message string if invalid, or `null` if valid.
 */
export async function validatePdfFile(
  file: File,
  maxSizeBytes: number = MAX_PDF_SIZE_BYTES
): Promise<string | null> {
  const maxLabel = formatMaxSizeLabel(maxSizeBytes);
  const lowerName = file.name.toLowerCase();

  const hasPdfExtension = lowerName.endsWith('.pdf');
  const hasValidMime = file.type === '' || file.type === 'application/pdf';

  if (!hasPdfExtension || !hasValidMime) {
    return 'Invalid file type. Please select a PDF (.pdf) file only.';
  }

  if (file.size === 0) {
    return 'The selected PDF file is empty. Please choose a valid notice PDF.';
  }

  if (file.size > maxSizeBytes) {
    return `File is too large (${formatFileSize(file.size)}). Maximum allowed size is ${maxLabel}.`;
  }

  // Verify the PDF magic header (`%PDF-`) to match backend validation and avoid trusting filename/MIME alone.
  try {
    const headerBuffer = await file.slice(0, PDF_MAGIC_HEADER.length).arrayBuffer();
    const headerBytes = new Uint8Array(headerBuffer);
    const headerText = String.fromCharCode(...headerBytes);
    if (headerText !== PDF_MAGIC_HEADER) {
      return 'Invalid PDF file. The file content does not appear to be a valid PDF document.';
    }
  } catch {
    return 'Could not read the selected file. Please try again.';
  }

  return null;
}

/**
 * Drag-and-drop PDF upload selector with strict client-side validation
 * for `.pdf` files <= 10 MB (M02 / M04).
 */
export const FileDropzone: React.FC<FileDropzoneProps> = ({
  selectedFile,
  onFileSelect,
  onValidationError,
  error = null,
  disabled = false,
  maxSizeBytes = MAX_PDF_SIZE_BYTES,
  id,
  className = '',
}) => {
  const generatedId = useId();
  const inputId = id ?? `notice-pdf-input-${generatedId}`;
  const errorId = `${inputId}-error`;
  const helpId = `${inputId}-help`;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);
  const validationSeqRef = useRef<number>(0);

  const [internalFile, setInternalFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isControlled = selectedFile !== undefined;
  const currentFile = isControlled ? selectedFile : internalFile;
  const displayedError = validationError ?? error;
  const maxSizeLabel = formatMaxSizeLabel(maxSizeBytes);

  const reportError = (message: string) => {
    setValidationError(message);
    onValidationError?.(message);
  };

  const resetFileInput = () => {
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const processFileList = async (files: FileList | null) => {
    if (disabled || !files || files.length === 0) return;

    if (files.length > 1) {
      reportError('Please select only one PDF file at a time.');
      resetFileInput();
      return;
    }

    const candidate = files[0];
    const seq = ++validationSeqRef.current;
    setValidationError(null);
    setIsValidating(true);

    const errorMessage = await validatePdfFile(candidate, maxSizeBytes);
    resetFileInput();

    if (seq !== validationSeqRef.current) return;
    setIsValidating(false);

    if (errorMessage) {
      reportError(errorMessage);
      return;
    }

    setValidationError(null);
    if (!isControlled) {
      setInternalFile(candidate);
    }
    onFileSelect?.(candidate);
  };

  const openFilePicker = () => {
    if (disabled || isValidating) return;
    inputRef.current?.click();
  };

  const handleRemove = () => {
    if (disabled) return;
    validationSeqRef.current += 1;
    setIsValidating(false);
    setValidationError(null);
    resetFileInput();
    if (!isControlled) {
      setInternalFile(null);
    }
    onFileSelect?.(null);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    void processFileList(e.target.files);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragging && e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (disabled) return;
    void processFileList(e.dataTransfer.files);
  };

  const dropzoneBorderClasses = disabled
    ? 'border-slate-200 bg-slate-50 cursor-not-allowed opacity-70'
    : isDragging
    ? 'border-indigo-500 bg-indigo-50 ring-4 ring-indigo-100 scale-[1.01]'
    : displayedError
    ? 'border-red-300 bg-red-50/40 hover:border-red-400'
    : currentFile
    ? 'border-indigo-200 bg-white'
    : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30';

  return (
    <div className={`w-full space-y-3 ${className}`.trim()}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".pdf,application/pdf"
        disabled={disabled}
        onChange={handleInputChange}
        aria-invalid={Boolean(displayedError)}
        aria-describedby={displayedError ? `${helpId} ${errorId}` : helpId}
        className="sr-only"
      />

      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed p-6 sm:p-8 transition-all duration-150 ${dropzoneBorderClasses}`}
      >
        {isDragging && !disabled && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-indigo-50/95 backdrop-blur-[1px] z-10"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm mb-2">
              <svg
                className="h-6 w-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <p className="text-sm font-semibold text-indigo-700">Drop your PDF file here</p>
            <p className="text-xs text-indigo-600/80 mt-0.5">Maximum size {maxSizeLabel}</p>
          </div>
        )}

        {currentFile ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 border border-red-200 text-red-600">
                <svg
                  className="h-6 w-6"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="9" y1="13" x2="15" y2="13" />
                  <line x1="9" y1="17" x2="13" y2="17" />
                </svg>
              </div>
              <div className="min-w-0 space-y-0.5">
                <p
                  title={currentFile.name}
                  className="text-sm font-semibold text-slate-900 truncate"
                >
                  {currentFile.name}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span>{formatFileSize(currentFile.size)}</span>
                  <span aria-hidden="true">&bull;</span>
                  <span className="font-medium text-emerald-700">Ready to upload</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={openFilePicker}
                disabled={disabled || isValidating}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={handleRemove}
                disabled={disabled}
                aria-label={`Remove ${currentFile.name}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <svg
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
                Remove
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600">
              {isValidating ? (
                <svg
                  className="h-6 w-6 animate-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                  />
                </svg>
              ) : (
                <svg
                  className="h-6 w-6"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              )}
            </div>

            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {isValidating
                  ? 'Validating PDF file...'
                  : 'Drag and drop your notice PDF here'}
              </p>
              <p id={helpId} className="text-xs text-slate-500">
                Only <span className="font-medium text-slate-700">.pdf</span> files up to{' '}
                <span className="font-medium text-slate-700">{maxSizeLabel}</span> are supported.
              </p>
            </div>

            <button
              type="button"
              onClick={openFilePicker}
              disabled={disabled || isValidating}
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              Choose PDF File
            </button>
          </div>
        )}

        {currentFile && (
          <p id={helpId} className="sr-only">
            Only PDF files up to {maxSizeLabel} are supported. Drop a new file or click Replace to
            change selection.
          </p>
        )}
      </div>

      {displayedError && (
        <div
          id={errorId}
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          <svg
            className="h-5 w-5 shrink-0 text-red-600 mt-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span className="leading-snug">{displayedError}</span>
        </div>
      )}
    </div>
  );
};

export default FileDropzone;
