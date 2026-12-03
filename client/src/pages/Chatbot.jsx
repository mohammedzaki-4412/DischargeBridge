import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileText,
  HelpCircle,
  Loader2,
  Send,
  UploadCloud,
  User,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import { askChatbot, getActivePlan } from '../services/api.js';

const STARTER_QUESTIONS = [
  'What medicines are in my confirmed plan and how often do I take them?',
  'When and where is my follow-up appointment?',
  'Can I drive tomorrow or take extra pain medicine? (test out-of-scope)',
];

export default function Chatbot() {
  const [activePlan, setActivePlan] = useState(null);
  const [loadingPlan, setLoadingPlan] = useState(true);
  const [planError, setPlanError] = useState('');

  const [messages, setMessages] = useState([
    {
      id: 'msg-welcome',
      role: 'assistant',
      text: 'Ask me about medications, follow-up appointments, diet, activity, or precautions in your confirmed discharge plan. If an answer is not in your document, I will tell you.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    getActivePlan()
      .then((data) => {
        if (active) setActivePlan(data.plan || null);
      })
      .catch((err) => {
        if (active) setPlanError(err.message || 'Unable to load active recovery plan.');
      })
      .finally(() => {
        if (active) setLoadingPlan(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function sendQuestion(questionText) {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await askChatbot(trimmed, activePlan?.planId);
      const assistantMsg = {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        text: res.answer,
        groundedInSource: res.groundedInSource,
        notInDocument: res.notInDocument,
        emergencyEscalation: res.emergencyEscalation,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now() + 1}`,
          role: 'assistant',
          isError: true,
          text: err.message || 'Unable to reach the chatbot right now. Please try again.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    sendQuestion(input);
  }

  if (loadingPlan) {
    return <StatePanel variant="loading" title="Loading confirmed plan context..." />;
  }

  if (planError) {
    return <StatePanel variant="error" title="Could not initialize chatbot" message={planError} />;
  }

  if (!activePlan) {
    return (
      <StatePanel
        variant="empty"
        title="Confirm a recovery plan before asking document questions"
        message="The chatbot only answers from a patient-confirmed discharge plan so unverified drafts are never used."
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/upload"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Upload Document</span>
            </Link>
            <Link
              to="/review"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <span>Review Draft</span>
            </Link>
          </div>
        }
      />
    );
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Document-Grounded Assistant
          </h1>
          {activePlan.sourceDocument?.fileName && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 wrap-anywhere">
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{activePlan.sourceDocument.fileName}</span>
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Answers are restricted to your confirmed discharge plan. For urgent symptoms (such as chest pain or trouble breathing), contact local emergency services immediately.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {STARTER_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => sendQuestion(q)}
              className="min-h-[40px] rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </header>

      <section
        aria-label="Conversation history"
        className="flex min-h-[340px] flex-col justify-between rounded-2xl border border-slate-200 bg-white shadow-2xs"
      >
        <div className="space-y-4 p-4 sm:p-5">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    isUser
                      ? 'bg-slate-900 text-white'
                      : msg.emergencyEscalation
                      ? 'bg-red-100 text-red-700'
                      : 'bg-teal-100 text-teal-800'
                  }`}
                >
                  {isUser ? (
                    <User className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>

                <div
                  className={`max-w-[85%] space-y-2 rounded-2xl px-4 py-2.5 text-sm leading-relaxed wrap-anywhere sm:max-w-[75%] ${
                    isUser
                      ? 'bg-slate-900 text-white'
                      : msg.emergencyEscalation
                      ? 'border border-red-300 bg-red-50 text-red-950'
                      : msg.isError
                      ? 'border border-red-200 bg-red-50 text-red-900'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  {!isUser && msg.emergencyEscalation && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Urgent Medical Care Notice</span>
                    </p>
                  )}
                  {!isUser && msg.notInDocument && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
                      <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Not specified in uploaded document</span>
                    </p>
                  )}
                  {!isUser && msg.groundedInSource && !msg.emergencyEscalation && !msg.notInDocument && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>From your confirmed plan</span>
                    </p>
                  )}
                  <p>{msg.text}</p>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-teal-600" aria-hidden="true" />
              <span>Checking your confirmed discharge instructions...</span>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="sticky bottom-0 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:p-4"
        >
          <label htmlFor="chat-question-input" className="sr-only">
            Ask a question about your discharge instructions
          </label>
          <div className="flex items-center gap-2">
            <input
              id="chat-question-input"
              type="text"
              disabled={sending}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your discharge instructions..."
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send question"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
