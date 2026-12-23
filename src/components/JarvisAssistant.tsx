import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageSquare,
  PhoneCall,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  auth,
  createSupportTicketInFirestore,
  subscribeToMySupportTickets,
} from '../firebase';
import {
  AppView,
  ConnectedWeb3Wallet,
  FiatCurrencyCode,
  SupportTicketCategory,
  SupportTicketRecord,
  SupportTicketWindow,
  UserProfile,
} from '../types/exchange';

interface JarvisSource {
  id: string;
  title: string;
}

interface JarvisMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources?: JarvisSource[];
  timestamp: number;
}

type SupportTab = 'chat' | 'complaint' | 'live_call';

interface JarvisAssistantProps {
  firebaseUser: User;
  profile: UserProfile;
  web3Wallet: ConnectedWeb3Wallet | null;
  activeView: AppView;
  selectedFiat: FiatCurrencyCode;
  walletConnected: boolean;
  vaultUnlocked: boolean;
  onNotify: (message: string, tone: 'success' | 'error') => void;
}

const STARTER_QUESTIONS = [
  'Which networks support USDT and USDC?',
  'How does live P2P on-chain release work?',
  'Why do I need ETH, BNB, or POL gas to withdraw tokens?',
  'Which features use real money vs local engine?',
];

const COMPLAINT_CATEGORIES: SupportTicketCategory[] = [
  'P2P Dispute',
  'Deposit / Withdraw',
  'Paystack Payment',
  'Account / Security',
];

const CALLBACK_WINDOWS: SupportTicketWindow[] = ['Immediate', 'Within 1 hour', 'Scheduled'];

const RobotBrainSpannerIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Antenna */}
    <line x1="11" y1="3" x2="11" y2="5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="11" cy="2.3" r="1.2" fill="currentColor" />
    {/* Robot Brain Dome */}
    <path
      d="M5 12.5C5 8.63401 7.68629 5.5 11 5.5C14.3137 5.5 17 8.63401 17 12.5V15.5C17 16.8807 15.8807 18 14.5 18H7.5C6.11929 18 5 16.8807 5 15.5V12.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    {/* Brain hemisphere divider & neural nodes */}
    <line x1="11" y1="5.8" x2="11" y2="11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M7.5 9.2C8.4 8.6 9.3 8.9 9.5 9.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    <path d="M14.5 9.2C13.6 8.6 12.7 8.9 12.5 9.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    {/* Visor Eyes */}
    <circle cx="8.6" cy="14" r="1.15" fill="currentColor" />
    <circle cx="13.4" cy="14" r="1.15" fill="currentColor" />
    {/* Robot Arm + Spanner / Wrench */}
    <path
      d="M17 15.5L20 13.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M23.8 6.8C22.4 6.4 20.9 7.1 20.4 8.4C20.1 9.2 20.3 10.1 20.7 10.8L17.4 17.6C17.1 18.2 17.4 18.9 18 19.2C18.6 19.5 19.3 19.2 19.6 18.6L22.9 11.8C23.7 11.6 24.4 11 24.8 10.2C25.3 9 24.8 7.6 23.8 6.8ZM22.4 9.5L21.5 9.1L22.2 7.7L23.1 8.1L22.4 9.5Z"
      fill="currentColor"
    />
  </svg>
);

function renderInlineFormatted(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-[var(--text-primary)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${keyCounter++}`}
          className="font-mono text-[11px] px-1 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--accent)] border border-[var(--border-subtle)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

function renderMessageLines(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="flex flex-col gap-1.5 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={`sp-${idx}`} className="h-1" />;
        }
        const bulletMatch = /^([-*]|\d+\.)\s+(.*)$/.exec(line);
        if (bulletMatch) {
          const marker = bulletMatch[1] === '-' || bulletMatch[1] === '*' ? '•' : bulletMatch[1];
          return (
            <div key={`li-${idx}`} className="flex items-start gap-2">
              <span className="text-[var(--accent)] font-mono shrink-0">{marker}</span>
              <span className="flex-1 min-w-0">{renderInlineFormatted(bulletMatch[2])}</span>
            </div>
          );
        }
        return <p key={`p-${idx}`}>{renderInlineFormatted(line)}</p>;
      })}
    </div>
  );
}

const formatTicketStatus = (status: SupportTicketRecord['status']): string => {
  if (status === 'resolved') return 'Resolved';
  if (status === 'in_review') return 'In Review';
  return 'Open';
};

export const JarvisAssistant: React.FC<JarvisAssistantProps> = ({
  firebaseUser,
  profile,
  web3Wallet,
  activeView,
  selectedFiat,
  walletConnected,
  vaultUnlocked,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<SupportTab>('chat');

  // AI Chat state
  const [messages, setMessages] = useState<JarvisMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);

  // Complaint state
  const [complaintCategory, setComplaintCategory] = useState<SupportTicketCategory>('P2P Dispute');
  const [complaintRef, setComplaintRef] = useState('');
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintDetails, setComplaintDetails] = useState('');
  const [complaintBusy, setComplaintBusy] = useState(false);

  // Live Support Callback state
  const [callTopic, setCallTopic] = useState<SupportTicketCategory>('Live Callback');
  const [callPhone, setCallPhone] = useState('');
  const [callWindow, setCallWindow] = useState<SupportTicketWindow>('Immediate');
  const [callRef, setCallRef] = useState('');
  const [callDetails, setCallDetails] = useState('');
  const [callBusy, setCallBusy] = useState(false);

  // Firestore Support Tickets history
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open || !firebaseUser?.emailVerified) return;
    const unsubscribe = subscribeToMySupportTickets(
      firebaseUser,
      (list) => {
        setTickets(list);
        setTicketsError(null);
      },
      () => {
        setTicketsError('Unable to load previous tickets right now.');
      }
    );
    return () => unsubscribe();
  }, [open, firebaseUser]);

  useEffect(() => {
    if (!open || activeTab !== 'chat') return;
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, open, activeTab]);

  useEffect(() => {
    if (!open) return;
    if (activeTab === 'chat') {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, activeTab]);

  const askJarvis = async (rawText: string, skipUserAppend = false) => {
    const question = rawText.trim();
    if (!question || busy) return;

    setErrorMsg(null);
    setLastFailedQuestion(null);

    const historyForServer = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    if (!skipUserAppend) {
      const userMsg: JarvisMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: question,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setDraft('');
    }

    setBusy(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Sign in with Google to ask Jarvis.');
      }

      const response = await fetch('/api/assistant/jarvis', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          question,
          history: historyForServer,
          context: {
            activeView,
            selectedFiat,
            walletConnected,
            vaultUnlocked,
          },
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        reply?: string;
        sources?: JarvisSource[];
        message?: string;
      };

      if (!response.ok || !payload.ok || !payload.reply) {
        throw new Error(payload.message || 'Jarvis could not answer right now.');
      }

      const assistantMsg: JarvisMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: payload.reply,
        sources: Array.isArray(payload.sources) ? payload.sources : undefined,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Jarvis right now.';
      setErrorMsg(message);
      setLastFailedQuestion(question);
    } finally {
      setBusy(false);
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askJarvis(draft);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void askJarvis(draft);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (complaintBusy) return;
    setComplaintBusy(true);
    try {
      const ticket = await createSupportTicketInFirestore(firebaseUser, profile, web3Wallet, {
        ticketType: 'complaint',
        category: complaintCategory,
        referenceId: complaintRef,
        contactPhone: '',
        preferredWindow: 'Written Ticket',
        subject: complaintSubject,
        details: complaintDetails,
      });
      setComplaintRef('');
      setComplaintSubject('');
      setComplaintDetails('');
      onNotify(`Complaint ${ticket.id} submitted to Sprint Support.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit complaint.';
      onNotify(msg, 'error');
    } finally {
      setComplaintBusy(false);
    }
  };

  const handleSubmitLiveCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (callBusy) return;
    setCallBusy(true);
    try {
      const ticket = await createSupportTicketInFirestore(firebaseUser, profile, web3Wallet, {
        ticketType: 'live_call',
        category: callTopic,
        referenceId: callRef,
        contactPhone: callPhone,
        preferredWindow: callWindow,
        subject: `Live Support Callback (${callWindow}) — ${callTopic}`,
        details: callDetails,
      });
      setCallRef('');
      setCallDetails('');
      onNotify(`Live callback request ${ticket.id} queued (${callWindow}).`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not queue live callback.';
      onNotify(msg, 'error');
    } finally {
      setCallBusy(false);
    }
  };

  const complaintTickets = tickets.filter((t) => t.ticketType === 'complaint');
  const callbackTickets = tickets.filter((t) => t.ticketType === 'live_call');

  return (
    <>
      {/* Minimal icon-only floating launcher (robot brain holding a spanner) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open support assistant"
          className="fixed bottom-5 right-5 z-40 w-9 h-9 inline-flex items-center justify-center rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] shadow-lg border border-black/15 dark:border-white/15 transition-transform hover:scale-105 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--text-primary)]"
        >
          <RobotBrainSpannerIcon className="w-[18px] h-[18px]" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Jarvis Support Center"
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
        >
          <div
            className="flex-1"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <aside className="w-full max-w-md h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col shadow-2xl">
            {/* Drawer Header */}
            <div className="px-5 pt-4 pb-3 border-b border-[var(--border-subtle)] flex flex-col gap-3 shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-md bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center shrink-0 text-[var(--accent)]">
                    <RobotBrainSpannerIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                      Jarvis
                    </h2>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      Sprint Assistance · Chat, Disputes &amp; Callback Desk
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeTab === 'chat' && messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMessages([]);
                        setErrorMsg(null);
                        setLastFailedQuestion(null);
                      }}
                      title="Clear conversation"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close Jarvis"
                    className="p-2 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Bybit-style Support Center Segmented Navigation */}
              <div
                role="tablist"
                aria-label="Support options"
                className="grid grid-cols-3 gap-1.5 bg-[var(--bg-elevated)] p-1 rounded-md border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'chat'}
                  onClick={() => setActiveTab('chat')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'chat'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'complaint'}
                  onClick={() => setActiveTab('complaint')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'complaint'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Complaint</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'live_call'}
                  onClick={() => setActiveTab('live_call')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'live_call'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                  <span>Live Call</span>
                </button>
              </div>
            </div>

            {/* TAB 1: JARVIS RAG CHAT */}
            {activeTab === 'chat' && (
              <>
                <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
                  {/* Jarvis Greeting Bubble — shown upon opening */}
                  <div className="flex flex-col items-start gap-1.5">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Jarvis
                    </span>
                    <div className="max-w-[92%] rounded-md px-3.5 py-2.5 text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] leading-relaxed flex flex-col gap-2">
                      <p>
                        Hi, I&apos;m Jarvis. How are you doing today, and how may I be of help?
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        Ask me anything about supported networks, P2P on-chain settlement, Paystack fees, or wallet recovery—or switch to{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('complaint')}
                          className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Complaint
                        </button>{' '}
                        or{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('live_call')}
                          className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Live Call
                        </button>{' '}
                        if you need a human agent.
                      </p>
                    </div>
                  </div>

                  {messages.length === 0 && (
                    <div className="flex flex-col gap-2 pt-2 border-t border-[var(--border-subtle)]">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                        Quick topics
                      </span>
                      {STARTER_QUESTIONS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={busy}
                          onClick={() => void askJarvis(q)}
                          className="text-left px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 border border-[var(--border-subtle)] rounded-md transition-colors cursor-pointer"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}

                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col gap-1.5 ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          {msg.role === 'user' ? 'You' : 'Jarvis'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div
                        className={`max-w-[90%] rounded-md px-3.5 py-2.5 text-xs ${
                          msg.role === 'user'
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-medium'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                        }`}
                      >
                        {msg.role === 'user' ? (
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        ) : (
                          renderMessageLines(msg.text)
                        )}
                      </div>

                      {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                        <div className="text-[11px] text-[var(--text-muted)] leading-snug max-w-[90%]">
                          <span>Sources: </span>
                          {msg.sources.map((src, i) => (
                            <React.Fragment key={src.id}>
                              {i > 0 && <span aria-hidden="true"> · </span>}
                              <span className="text-[var(--text-secondary)]">{src.title}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {busy && (
                    <div className="flex flex-col items-start gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                        Jarvis
                      </span>
                      <div className="rounded-md px-3.5 py-2.5 text-xs bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        Checking Sprint knowledge base...
                      </div>
                    </div>
                  )}

                  {errorMsg && (
                    <div className="rounded-md border border-[var(--sell)]/40 bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--sell)] flex items-center justify-between gap-3">
                      <span className="flex-1 min-w-0 leading-relaxed">{errorMsg}</span>
                      {lastFailedQuestion && (
                        <button
                          type="button"
                          onClick={() => void askJarvis(lastFailedQuestion, true)}
                          disabled={busy}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded shrink-0 cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}

                  <div ref={feedEndRef} />
                </div>

                <form
                  onSubmit={handleChatSubmit}
                  className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-2 shrink-0"
                >
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={inputRef}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      rows={2}
                      maxLength={1000}
                      placeholder="Ask about networks, P2P release, fees, or wallet backup..."
                      className="flex-1 resize-none bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                    <button
                      type="submit"
                      disabled={busy || !draft.trim()}
                      aria-label="Send message to Jarvis"
                      className="h-10 px-4 inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--accent-fg)] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Never paste your 12-word recovery phrase or private keys into chat.
                  </p>
                </form>
              </>
            )}

            {/* TAB 2: CUSTOMER COMPLAINT / DISPUTE DESK */}
            {activeTab === 'complaint' && (
              <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    File a Complaint or P2P Dispute
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Submit an issue with a P2P order, Paystack payment, or chain transfer. Tickets are saved directly to your account queue for support review.
                  </p>
                </div>

                <form onSubmit={handleSubmitComplaint} className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">Category</span>
                    <select
                      value={complaintCategory}
                      onChange={(e) => setComplaintCategory(e.target.value as SupportTicketCategory)}
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)]"
                    >
                      {COMPLAINT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Order ID or Tx Hash (optional)
                    </span>
                    <input
                      type="text"
                      value={complaintRef}
                      onChange={(e) => setComplaintRef(e.target.value)}
                      maxLength={128}
                      placeholder="e.g. p2p-173... or 0x..."
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">Subject</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={120}
                      value={complaintSubject}
                      onChange={(e) => setComplaintSubject(e.target.value)}
                      placeholder="Short summary of the problem"
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">Details</span>
                    <textarea
                      required
                      minLength={5}
                      maxLength={1000}
                      rows={4}
                      value={complaintDetails}
                      onChange={(e) => setComplaintDetails(e.target.value)}
                      placeholder="Explain what happened, amount, network, and bank/reference details (never share recovery phrases)..."
                      className="resize-none bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={complaintBusy || complaintSubject.trim().length < 3 || complaintDetails.trim().length < 5}
                    className="h-10 px-4 inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--accent-fg)] text-xs font-bold transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{complaintBusy ? 'Submitting Ticket...' : 'Submit Complaint'}</span>
                  </button>
                </form>

                {/* Ticket History */}
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Your Submitted Complaints ({complaintTickets.length})
                    </span>
                  </div>

                  {ticketsError && (
                    <p className="text-[11px] text-[var(--sell)]">{ticketsError}</p>
                  )}

                  {complaintTickets.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No complaints filed on this account yet.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {complaintTickets.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 flex flex-col gap-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)] truncate">
                              {t.subject}
                            </span>
                            <span className="text-[11px] font-mono text-[var(--accent)] shrink-0">
                              {formatTicketStatus(t.status)}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {t.category}
                            {t.referenceId ? ` · Ref: ${t.referenceId.slice(0, 18)}` : ''}
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                            {t.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: LIVE SUPPORT CALLBACK PANEL */}
            {activeTab === 'live_call' && (
              <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Request Live Support Call
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Submit your phone or WhatsApp number and preferred callback window. Your request is logged in Sprint Support so a specialist can reach out directly.
                  </p>
                </div>

                <form onSubmit={handleSubmitLiveCall} className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">Call Topic</span>
                    <select
                      value={callTopic}
                      onChange={(e) => setCallTopic(e.target.value as SupportTicketCategory)}
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)]"
                    >
                      <option value="Live Callback">General Live Support</option>
                      <option value="P2P Dispute">Urgent P2P Trade Assistance</option>
                      <option value="Deposit / Withdraw">On-Chain Deposit / Withdraw</option>
                      <option value="Paystack Payment">Paystack Fiat Checkout</option>
                      <option value="Account / Security">Account &amp; Security</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Phone / WhatsApp Number
                    </span>
                    <input
                      type="tel"
                      required
                      minLength={6}
                      maxLength={40}
                      value={callPhone}
                      onChange={(e) => setCallPhone(e.target.value)}
                      placeholder="e.g. +234 801 234 5678"
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <div className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Preferred Callback Window
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CALLBACK_WINDOWS.map((win) => (
                        <button
                          key={win}
                          type="button"
                          onClick={() => setCallWindow(win)}
                          className={`py-2 px-2 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            callWindow === win
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {win}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Order ID or Tx Hash (optional)
                    </span>
                    <input
                      type="text"
                      value={callRef}
                      onChange={(e) => setCallRef(e.target.value)}
                      maxLength={128}
                      placeholder="Optional reference"
                      className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      How can the specialist help?
                    </span>
                    <textarea
                      required
                      minLength={5}
                      maxLength={1000}
                      rows={3}
                      value={callDetails}
                      onChange={(e) => setCallDetails(e.target.value)}
                      placeholder="Briefly describe what you would like to resolve on the call..."
                      className="resize-none bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={callBusy || callPhone.trim().length < 6 || callDetails.trim().length < 5}
                    className="h-10 px-4 inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--accent-fg)] text-xs font-bold transition-colors cursor-pointer"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>{callBusy ? 'Queueing Callback...' : 'Request Live Callback'}</span>
                  </button>
                </form>

                {/* Callback Queue History */}
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Queued Callback Requests ({callbackTickets.length})
                  </span>

                  {callbackTickets.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No callback requests scheduled yet.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {callbackTickets.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 flex flex-col gap-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                              {t.status === 'resolved' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              ) : (
                                <Clock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              )}
                              <span>{t.preferredWindow} Callback</span>
                            </span>
                            <span className="text-[11px] font-mono text-[var(--accent)] shrink-0">
                              {formatTicketStatus(t.status)}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] font-mono">
                            {t.contactPhone} · {t.category}
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                            {t.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
};
