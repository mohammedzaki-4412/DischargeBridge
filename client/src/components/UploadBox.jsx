import { useRef, useState } from 'react';
import { FileText, Loader2, UploadCloud, XCircle } from 'lucide-react';

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_SIZE_BYTES = 10 * 1024 * 1024;

export default function UploadBox({
  selectedFile,
  onFileSelected,
  uploading = false,
  progress = 0,
  serverError = '',
}) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [validationError, setValidationError] = useState('');

  const displayedError = validationError || serverError;

  function validateAndSelect(file) {
    setValidationError('');
    if (!file) return;

    const validType =
      ACCEPTED_TYPES.includes(file.type) ||
      /\.(pdf|jpe?g|png)$/i.test(file.name);

    if (!validType) {
      onFileSelected(null);
      setValidationError(
        'Unsupported file format. Please choose a PDF, JPG, JPEG, or PNG file.'
      );
      return;
    }

    if (file.size <= 0) {
      onFileSelected(null);
      setValidationError('Selected file is empty. Please choose a valid document.');
      return;
    }

    if (file.size > MAX_SIZE_BYTES) {
      onFileSelected(null);
      setValidationError(
        'File exceeds the 10 MB size limit. Please upload a smaller file.'
      );
      return;
    }

    onFileSelected(file);
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (!uploading) {
            validateAndSelect(e.dataTransfer.files?.[0]);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition sm:p-8 ${
          dragActive
            ? 'border-teal-500 bg-teal-50/70'
            : 'border-slate-300 bg-white hover:border-teal-400'
        }`}
      >
        <input
          ref={inputRef}
          id="discharge-file-input"
          type="file"
          disabled={uploading}
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          className="sr-only"
          onChange={(e) => validateAndSelect(e.target.files?.[0])}
        />

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
          {uploading ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          ) : (
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <h2 className="mt-3 text-base font-semibold text-slate-900">
          Select your discharge summary
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Tap below to choose a PDF, JPG, or PNG file (max 10 MB). Use synthetic test files during hackathon demos.
        </p>

        <div className="mt-5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{uploading ? `Uploading (${progress}%)...` : 'Choose PDF or Image'}</span>
          </button>
        </div>
      </div>

      {uploading && (
        <div
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="rounded-xl border border-teal-200 bg-white p-3.5"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>Uploading securely to private storage...</span>
            <span>{progress}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-teal-600 transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {displayedError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900"
        >
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span className="wrap-anywhere">{displayedError}</span>
        </div>
      )}

      {selectedFile && !displayedError && (
        <div className="flex flex-col gap-3 rounded-xl border border-teal-200 bg-teal-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 wrap-anywhere">
                {selectedFile.name}
              </p>
              <p className="text-xs text-slate-600">
                {(selectedFile.size / 1024).toFixed(1)} KB • Ready to upload
              </p>
            </div>
          </div>
          {!uploading && (
            <button
              type="button"
              onClick={() => {
                onFileSelected(null);
                if (inputRef.current) inputRef.current.value = '';
              }}
              className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
