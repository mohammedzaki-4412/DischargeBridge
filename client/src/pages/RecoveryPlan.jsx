import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bandage,
  Calendar,
  CheckCircle2,
  FileText,
  FlaskConical,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Utensils,
} from 'lucide-react';
import MedicationCard from '../components/MedicationCard.jsx';
import StatePanel from '../components/StatePanel.jsx';
import {
  attestApprovedPlan,
  getActivePlan,
  getRecoveryOverview,
} from '../services/api.js';

function InstructionBlock({ icon: Icon, title, item }) {
  const hasContent = Boolean(item?.sourceText || item?.plainExplanation);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
      </div>

      {hasContent ? (
        <div className="mt-3 space-y-2 text-sm">
          {item.plainExplanation && (
            <div>
              <p className="text-xs font-semibold text-slate-500">Plain-language explanation</p>
              <p className="mt-0.5 text-slate-800 leading-relaxed wrap-anywhere">
                {item.plainExplanation}
              </p>
            </div>
          )}
          {item.sourceText && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600 wrap-anywhere">
              Source: {item.sourceText}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm italic text-slate-500">
          Not specified in discharge record
        </p>
      )}
    </section>
  );
}

export default function RecoveryPlan() {
  const [plan, setPlan] = useState(null);
  const [hospitalCase, setHospitalCase] = useState(null);
  const [pendingReview, setPendingReview] = useState(false);
  const [attesting, setAttesting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadPlan() {
    setLoading(true);
    setError('');
    try {
      const [planData, overviewData] = await Promise.all([
        getActivePlan(),
        getRecoveryOverview().catch(() => null),
      ]);
      setPlan(planData.plan || null);
      setHospitalCase(overviewData?.hospitalCase || null);
      setPendingReview(Boolean(overviewData?.pendingClinicianReview));
    } catch (err) {
      setError(err.message || 'Unable to load your recovery plan.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePatientAttest() {
    if (!plan?.planId || attesting) return;
    setAttesting(true);
    try {
      const res = await attestApprovedPlan(plan.planId);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              patientAttested: res.patientAttested,
              patientAttestedAt: res.patientAttestedAt,
            }
          : prev
      );
    } catch (err) {
      setError(err.message || 'Unable to record acknowledgement.');
    } finally {
      setAttesting(false);
    }
  }

  useEffect(() => {
    loadPlan();
  }, []);

  if (loading) {
    return <StatePanel variant="loading" title="Loading confirmed recovery plan..." />;
  }

  if (error) {
    return (
      <StatePanel
        variant="error"
        title="Could not load recovery plan"
        message={error}
        action={
          <button
            type="button"
            onClick={loadPlan}
            className="min-h-[44px] rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
          >
            Retry
          </button>
        }
      />
    );
  }

  if (!plan) {
    return (
      <StatePanel
        variant="empty"
        title={
          pendingReview
            ? 'Your recovery plan is being reviewed by your care team.'
            : 'No approved recovery plan yet'
        }
        message={
          pendingReview
            ? 'Your hospital has sent your discharge information. Only clinician-approved plans are shown as official recovery instructions.'
            : 'Your hospital discharge information has not been received yet. Once your hospital completes your discharge process and a clinician approves your plan, it will appear here.'
        }
        action={
          <Link
            to="/dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <span>Return to Dashboard</span>
          </Link>
        }
      />
    );
  }

  const {
    confirmedFields,
    confirmedAt,
    sourceDocument,
    clinicianApproved,
    clinicianApprovedAt,
    clinicianNotes,
    patientAttested,
    patientAttestedAt,
  } = plan;
  const { patientSummary, medications, followUps, instructions } = confirmedFields;

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
                clinicianApproved
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-teal-100 text-teal-900'
              }`}
            >
              {clinicianApproved && <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
              {clinicianApproved
                ? 'Hospital Clinician-Approved Plan'
                : 'Patient Self-Attested Plan'}
            </span>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {patientSummary?.dischargeDate
                ? `Discharged ${patientSummary.dischargeDate}`
                : 'Discharge date not specified'}
            </p>
          </div>
          <span className="text-xs text-slate-500">
            {clinicianApproved && clinicianApprovedAt
              ? `Clinician approved ${new Date(clinicianApprovedAt).toLocaleString()}`
              : `Confirmed ${new Date(confirmedAt).toLocaleString()}`}
          </span>
        </div>

        <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Your Recovery Plan
        </h1>

        <p className="mt-2 text-sm text-slate-700 leading-relaxed wrap-anywhere">
          {patientSummary?.plainLanguageOverview || 'Not specified in discharge record'}
        </p>

        {clinicianNotes && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
            <span className="font-bold">Clinician note: </span>
            {clinicianNotes}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {sourceDocument && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <FileText className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <span className="wrap-anywhere">
                Source document: <span className="font-semibold">{sourceDocument.fileName}</span>
              </span>
            </div>
          )}

          {clinicianApproved && (
            <div className="flex items-center gap-2 text-xs">
              {patientAttested ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1 font-semibold text-teal-800">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Read &amp; acknowledged by you ({new Date(patientAttestedAt).toLocaleDateString()})
                </span>
              ) : (
                <button
                  type="button"
                  disabled={attesting}
                  onClick={handlePatientAttest}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-teal-600 px-3 py-1.5 font-semibold text-teal-700 hover:bg-teal-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{attesting ? 'Saving...' : 'Acknowledge I Read This Plan'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {hospitalCase && hospitalCase.labReports?.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-slate-900">
            <FlaskConical className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            <h2 className="text-base font-bold">Hospital Discharge Lab Summary</h2>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {hospitalCase.labReports.map((lab, idx) => (
              <div key={idx} className="rounded-xl bg-slate-50 p-3 text-xs">
                <p className="font-bold text-slate-900">{lab.test_name}</p>
                <p className="mt-0.5 font-semibold text-slate-700">
                  {lab.result || 'Pending'} {lab.unit || ''}
                </p>
                {(lab.reference_range || lab.status) && (
                  <p className="mt-0.5 text-slate-500">
                    Ref: {lab.reference_range || 'N/A'} • {lab.status || ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Confirmed Medications</h2>
        {medications?.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {medications.map((med, idx) => (
              <MedicationCard key={med.id || idx} medication={med} />
            ))}
          </div>
        ) : (
          <p className="text-sm italic text-slate-500">Not specified in discharge record</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Follow-Up Appointments</h2>
        {followUps?.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {followUps.map((fu, idx) => (
              <div
                key={fu.id || idx}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                    <Calendar className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 wrap-anywhere">
                      {fu.specialtyOrDoctor || 'Follow-up appointment'}
                    </h3>
                    <p className="mt-0.5 text-sm font-medium text-slate-700">
                      {[fu.date || 'Date not specified', fu.time].filter(Boolean).join(' at ')}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 wrap-anywhere">
                      {fu.location || 'Location not specified'}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm italic text-slate-500">Not specified in discharge record</p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <InstructionBlock icon={Utensils} title="Diet Guidance" item={instructions?.diet} />
        <InstructionBlock icon={Activity} title="Activity Guidance" item={instructions?.activity} />
        <InstructionBlock
          icon={Bandage}
          title="Wound / Care Instructions"
          item={instructions?.woundCare}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-red-200 bg-red-50/60 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-red-900">
            <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <h2 className="text-base font-bold">Warning Signs &amp; Precautions</h2>
          </div>
          {instructions?.precautions?.length > 0 ? (
            <ul className="mt-3 space-y-2.5 text-sm text-red-950">
              {instructions.precautions.map((item, idx) => (
                <li key={idx} className="rounded-xl bg-white/80 p-3 wrap-anywhere">
                  <p className="font-medium">
                    {item.plainExplanation || item.sourceText}
                  </p>
                  {item.sourceText && (
                    <p className="mt-1 font-mono text-xs text-slate-600">
                      Source: {item.sourceText}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm italic text-red-900/70">
              Not specified in discharge record
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2 text-slate-900">
            <PhoneCall className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
            <h2 className="text-base font-bold">Care Team Contacts</h2>
          </div>
          {instructions?.emergencyContacts?.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {instructions.emergencyContacts.map((contact, idx) => (
                <li
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm"
                >
                  <span className="font-medium text-slate-700 wrap-anywhere">
                    {contact.label || 'Contact'}
                  </span>
                  <span className="font-semibold text-slate-900 wrap-anywhere">
                    {contact.value || 'Not specified'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm italic text-slate-500">
              Not specified in discharge record
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
