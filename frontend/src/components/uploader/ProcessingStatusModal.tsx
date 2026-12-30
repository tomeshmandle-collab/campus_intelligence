import React, { useEffect, useId } from 'react';

export type ProcessingStep = 'uploading' | 'processing' | 'success' | 'error';

export interface ProcessingStatusModalProps {
  /** Controls whether the modal is visible. */
  isOpen: boolean;
  /** Current step of the upload and processing lifecycle. */
  status: ProcessingStep;
  /** Upload progress percentage from 0 to 100 (used in Step 1: uploading). */
  uploadProgress?: number;
  /** Optional selected PDF filename shown for context. */
  fileName?: string;
  /** Optional notice ID returned by the backend for navigation to the review screen. */
  noticeId?: string | null;
  /** Optional secondary status message from the backend during processing. */
  processingMessage?: string;
  /** Error reason returned by the backend (used in Step 4: error). */
  errorMessage?: string | null;
  /** Called when the user clicks "Open Review Screen" in the success step. */
  onOpenReview?: (noticeId?: string | null) => void;
  /** Called when the user clicks "Try Again" in the error step. */
  onRetry?: () => void;
  /** Called when the modal is dismissed (available in success and error steps). */
  onClose?: () => void;
}

const DEFAULT_PROCESSING_MESSAGE = 'Extracting text & validating notice with AI...';
const DEFAULT_ERROR_MESSAGE =
  'The notice could not be processed. Please check the file and try again.';

interface StepDescriptor {
  id: 'upload' | 'process' | 'done';
  label: string;
}

const STEPPER_ITEMS: readonly StepDescriptor[] = [
  { id: 'upload', label: 'Upload' },
  { id: 'process', label: 'Processing' },
  { id: 'done', label: 'Ready' },
] as const;

function getStepState(
  stepId: StepDescriptor['id'],
  status: ProcessingStep
): 'complete' | 'active' | 'error' | 'upcoming' {
  if (status === 'uploading') {
    return stepId === 'upload' ? 'active' : 'upcoming';
  }
  if (status === 'processing') {
    if (stepId === 'upload') return 'complete';
    if (stepId === 'process') return 'active';
    return 'upcoming';
  }
  if (status === 'success') {
    return 'complete';
  }
  // status === 'error'
  if (stepId === 'upload') return 'complete';
  if (stepId === 'process') return 'error';
  return 'upcoming';
}

function navigateToReview(noticeId: string): void {
  const path = `/admin/review/${encodeURIComponent(noticeId)}`;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * Multi-step modal displaying PDF upload progress, AI processing status,
 * review-ready success confirmation, and backend error feedback (M02).
 */
export const ProcessingStatusModal: React.FC<ProcessingStatusModalProps> = ({
  isOpen,
  status,
  uploadProgress = 0,
  fileName,
  noticeId = null,
  processingMessage,
  errorMessage,
  onOpenReview,
  onRetry,
  onClose,
}) => {
  const titleId = useId();
  const descriptionId = useId();

  const canClose = (status === 'success' || status === 'error') && Boolean(onClose);
  const clampedProgress = Math.min(100, Math.max(0, Math.round(uploadProgress)));
  const resolvedError = errorMessage?.trim() || DEFAULT_ERROR_MESSAGE;

  useEffect(() => {
    if (!isOpen || !canClose) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, canClose, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleOpenReview = () => {
    if (onOpenReview) {
      onOpenReview(noticeId);
      return;
    }
    if (noticeId) {
      navigateToReview(noticeId);
    }
  };

  const canOpenReview = Boolean(onOpenReview || noticeId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onClick={(e) => {
        if (canClose && e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-6 sm:p-7 space-y-6"
      >
        {/* Close button (only enabled once uploading/processing finishes) */}
        {canClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute top-4 right-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
          >
            <svg
              className="h-5 w-5"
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
          </button>
        )}

        {/* Stepper Indicator */}
        <ol aria-label="Upload progress steps" className="flex items-center justify-between gap-2">
          {STEPPER_ITEMS.map((step, index) => {
            const stepState = getStepState(step.id, status);
            const isLast = index === STEPPER_ITEMS.length - 1;

            return (
              <React.Fragment key={step.id}>
                <li
                  aria-current={stepState === 'active' || stepState === 'error' ? 'step' : undefined}
                  className="flex items-center gap-2 shrink-0"
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                      stepState === 'complete'
                        ? 'bg-emerald-600 text-white'
                        : stepState === 'active'
                        ? 'bg-indigo-600 text-white ring-4 ring-indigo-100'
                        : stepState === 'error'
                        ? 'bg-red-600 text-white ring-4 ring-red-100'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    {stepState === 'complete' ? (
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : stepState === 'error' ? (
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      stepState === 'complete'
                        ? 'text-emerald-700'
                        : stepState === 'active'
                        ? 'text-indigo-700'
                        : stepState === 'error'
                        ? 'text-red-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {step.label}
                  </span>
                </li>

                {!isLast && (
                  <div
                    aria-hidden="true"
                    className={`h-0.5 flex-1 rounded-full transition-colors ${
                      stepState === 'complete' ? 'bg-emerald-500' : 'bg-slate-200'
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </ol>

        {/* Optional file name context pill */}
        {fileName && (
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <svg
              className="h-4 w-4 shrink-0 text-slate-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <span title={fileName} className="font-medium text-slate-800 truncate">
              {fileName}
            </span>
          </div>
        )}

        {/* Step 1: Uploading */}
        {status === 'uploading' && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <svg
                  className="h-5 w-5"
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
              </div>
              <div className="space-y-0.5">
                <h2 id={titleId} className="text-lg font-bold text-slate-900">
                  Uploading notice
                </h2>
                <p id={descriptionId} className="text-sm text-slate-500">
                  Securely transferring your PDF file to campus storage...
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-600">Upload progress</span>
                <span className="font-mono text-indigo-700">{clampedProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampedProgress}
                className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
              >
                <div
                  className={`h-full rounded-full bg-indigo-600 transition-all duration-300 ease-out ${
                    clampedProgress < 100 ? 'animate-pulse' : ''
                  }`}
                  style={{ width: `${clampedProgress}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Processing */}
        {status === 'processing' && (
          <div role="status" aria-live="polite" className="text-center space-y-4 py-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <svg
                className="h-7 w-7 animate-spin"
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
            </div>
            <div className="space-y-1.5">
              <h2 id={titleId} className="text-lg font-bold text-slate-900">
                Processing notice
              </h2>
              <p id={descriptionId} className="text-sm font-medium text-indigo-700">
                {DEFAULT_PROCESSING_MESSAGE}
              </p>
              {processingMessage && processingMessage.trim() !== DEFAULT_PROCESSING_MESSAGE && (
                <p className="text-xs text-slate-500">{processingMessage.trim()}</p>
              )}
              <p className="text-xs text-slate-400 pt-1">
                This may take a moment. Please keep this window open.
              </p>
            </div>
          </div>
        )}

        {/* Step 3: Success */}
        {status === 'success' && (
          <div className="space-y-5">
            <div className="text-center space-y-3 py-1">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600">
                <svg
                  className="h-7 w-7"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              </div>
              <div className="space-y-1">
                <h2 id={titleId} className="text-lg font-bold text-slate-900">
                  Notice ready for review
                </h2>
                <p id={descriptionId} className="text-sm text-slate-500">
                  Text extraction and validation completed. Open the review screen to verify
                  extracted details before publishing.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
                >
                  Close
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenReview}
                disabled={!canOpenReview}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Open Review Screen
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Error */}
        {status === 'error' && (
          <div className="space-y-5">
            <div className="text-center space-y-3 pt-1">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 border border-red-200 text-red-600">
                <svg
                  className="h-7 w-7"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <div className="space-y-1">
                <h2 id={titleId} className="text-lg font-bold text-slate-900">
                  Processing failed
                </h2>
                <p id={descriptionId} className="text-sm text-slate-500">
                  The backend reported an issue while handling your notice.
                </p>
              </div>
            </div>

            <div
              role="alert"
              aria-live="assertive"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 break-words"
            >
              {resolvedError}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
                >
                  Close
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                disabled={!onRetry}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ProcessingStatusModal;
