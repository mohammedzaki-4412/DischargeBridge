import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FileText,
  Trash2,
  Upload,
} from 'lucide-react';
import UploadBox from '../components/UploadBox.jsx';
import StatePanel from '../components/StatePanel.jsx';
import {
  deleteDocument,
  listDocuments,
  uploadDocument,
} from '../services/api.js';

const WORKFLOW_STEPS = [
  '1. Upload PDF or image (JPG/PNG)',
  '2. AI extracts fields as an unverified draft',
  '3. You review, edit, and confirm',
  '4. Dashboard, reminders & chatbot activate',
];

const STATUS_BADGES = {
  uploaded: 'bg-sky-50 text-sky-800 border-sky-200',
  processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  needs_review: 'bg-amber-50 text-amber-900 border-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
};

export default function UploadDocument() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [uploadedDoc, setUploadedDoc] = useState(null);

  const [documents, setDocuments] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  async function refreshDocuments() {
    setLoadingList(true);
    setListError('');
    try {
      const data = await listDocuments();
      setDocuments(data.documents || []);
    } catch (err) {
      setListError(err.message || 'Unable to load your uploaded documents.');
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    refreshDocuments();
  }, []);

  async function handleUpload() {
    if (!selectedFile || uploading) return;
    setUploading(true);
    setProgress(0);
    setUploadError('');
    setUploadedDoc(null);

    try {
      const result = await uploadDocument(selectedFile, setProgress);
      setUploadedDoc(result);
      setSelectedFile(null);
      await refreshDocuments();
    } catch (err) {
      setUploadError(err.message || 'Document upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(documentId) {
    setDeletingId(documentId);
    try {
      await deleteDocument(documentId);
      setDocuments((prev) => prev.filter((doc) => doc.documentId !== documentId));
      if (uploadedDoc?.documentId === documentId) {
        setUploadedDoc(null);
      }
    } catch (err) {
      setListError(err.message || 'Unable to delete document.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Upload Discharge Document
        </h1>
        <p className="text-sm text-slate-600">
          Upload a synthetic discharge summary PDF or photo. Nothing becomes active until you review and confirm it.
        </p>
      </header>

      <UploadBox
        selectedFile={selectedFile}
        onFileSelected={(file) => {
          setUploadError('');
          setSelectedFile(file);
        }}
        uploading={uploading}
        progress={progress}
        serverError={uploadError}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          Accepted formats: PDF, JPG, JPEG, PNG • Max size: 10 MB
        </p>

        <button
          type="button"
          disabled={!selectedFile || uploading}
          onClick={handleUpload}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{uploading ? `Uploading (${progress}%)...` : 'Upload Document'}</span>
        </button>
      </div>

      {uploadedDoc && (
        <StatePanel
          variant="success"
          title="Document uploaded securely"
          message={`${uploadedDoc.fileName} (${uploadedDoc.status}) — ID: ${uploadedDoc.documentId}`}
          action={
            <Link
              to={`/review?documentId=${uploadedDoc.documentId}`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <span>Review &amp; Extract</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          }
        />
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">
            Your Uploaded Documents
          </h2>
          <button
            type="button"
            onClick={refreshDocuments}
            className="min-h-[40px] rounded-lg px-2.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
          >
            Refresh
          </button>
        </div>

        {loadingList && (
          <StatePanel variant="loading" title="Loading uploaded documents..." />
        )}

        {!loadingList && listError && (
          <StatePanel variant="error" title="Could not load documents" message={listError} />
        )}

        {!loadingList && !listError && documents.length === 0 && (
          <StatePanel
            variant="empty"
            title="No documents uploaded yet"
            message="Choose a synthetic PDF or image above to store your first discharge document."
          />
        )}

        {!loadingList && !listError && documents.length > 0 && (
          <ul className="space-y-3">
            {documents.map((doc) => (
              <li
                key={doc.documentId}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 wrap-anywhere">
                      {doc.fileName}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {(doc.sizeBytes / 1024).toFixed(1)} KB •{' '}
                      {new Date(doc.uploadedAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold capitalize ${
                      STATUS_BADGES[doc.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {doc.status.replace('_', ' ')}
                  </span>

                  <Link
                    to={`/review?documentId=${doc.documentId}`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    disabled={deletingId === doc.documentId}
                    onClick={() => handleDelete(doc.documentId)}
                    aria-label={`Delete ${doc.fileName}`}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">
                      {deletingId === doc.documentId ? 'Deleting...' : 'Delete'}
                    </span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <FileCheck2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <h2>How verification protects accuracy</h2>
        </div>
        <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {WORKFLOW_STEPS.map((step) => (
            <li
              key={step}
              className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs font-medium text-slate-700 sm:text-sm"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
              <span>{step}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
