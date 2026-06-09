import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { useLang } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useChat, usePatientSummary, useScanHistory, useCheckinHistory } from '@/hooks/useData';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

const SoleAssistant: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [hasProactive, setHasProactive] = useState(true);
  const { t } = useLang();
  const { patient } = useAuth();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const patientId = patient?.id || 'demo';
  const { data: summary } = usePatientSummary(patientId);
  const { data: scans = [] } = useScanHistory(patientId, 30);
  const { data: checkins = [] } = useCheckinHistory(patientId, 30);
  const { mutate: sendChat, isPending } = useChat();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = (text?: string) => {
    const msg = text || input.trim();
    if (!msg) return;
    setInput('');
    setHasProactive(false);

    const userMessage: ChatMessage = { role: 'user', content: msg, timestamp: new Date() };
    setMessages(prev => [...prev, userMessage]);
    setTyping(true);

    sendChat(msg, {
      onSuccess: (response) => {
        setMessages(prev => [...prev, { role: 'assistant', content: response.reply, timestamp: new Date() }]);
        setTyping(false);
      },
      onError: () => {
        setMessages(prev => [...prev, { 
          role: 'assistant', 
          content: t('error_loading') || 'Sorry, I encountered an error. Please try again.', 
          timestamp: new Date() 
        }]);
        setTyping(false);
      },
    });
  };

  const handleOpen = () => {
    setOpen(true);
    if (messages.length === 0 && hasProactive && scans.length > 0) {
      setTimeout(() => {
        const lastScan = scans[scans.length - 1];
        let greeting = `Hello! I notice your foot health metrics show an overall risk score of ${lastScan.overall_risk}. How can I help?`;
        
        if (lastScan.trend_pct > 5) {
          greeting = `I noticed your heel risk has risen recently. Would you like to know what this could mean?`;
        }
        
        setMessages([{
          role: 'assistant',
          content: greeting,
          timestamp: new Date(),
        }]);
        setHasProactive(false);
      }, 500);
    }
  };

  const currentPatient = patient;
  const suggestions = [
    t('ask_worse') || 'Is it getting worse?',
    t('ask_grade') || 'What grade am I?', 
    t('ask_doctor') || 'Should I see a doctor?'
  ];

  return (
    <>
      {/* Floating button */}
      <button
        onClick={handleOpen}
        className="fixed bottom-20 right-4 z-50 w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center medical-shadow-lg hover:scale-105 transition-transform"
      >
        <MessageCircle size={22} />
        {hasProactive && (
          <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-grade-danger animate-pulse" />
        )}
      </button>

      {/* Chat panel */}
      {open && (
        <div className="fixed inset-x-0 bottom-0 z-50 bg-surface border-t border-border rounded-t-modal medical-shadow-lg animate-fade-in"
          style={{ height: '70vh', maxHeight: '600px' }}>
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div>
              <h3 className="text-sm font-semibold text-foreground">{t('sole_assistant')}</h3>
              <p className="text-xs text-text-muted">{t('powered_by')}</p>
            </div>
            <button onClick={() => setOpen(false)} className="p-1 hover:bg-secondary rounded-lg text-text-secondary">
              <X size={18} />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ height: 'calc(100% - 120px)' }}>
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 justify-center pt-8">
                {suggestions.map(s => (
                  <button key={s} onClick={() => handleSend(s)}
                    className="px-3 py-1.5 rounded-pill border border-primary text-primary text-xs font-medium hover:bg-accent transition-colors">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] px-3 py-2 rounded-xl text-sm ${
                  msg.role === 'user'
                    ? 'bg-primary text-primary-foreground rounded-br-sm'
                    : 'bg-surface-elevated border border-border text-foreground rounded-bl-sm'
                }`}>
                  {msg.content}
                  <div className={`text-[10px] mt-1 ${msg.role === 'user' ? 'text-primary-foreground/70' : 'text-text-muted'}`}>
                    {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            ))}
            {typing && (
              <div className="flex justify-start">
                <div className="bg-surface-elevated border border-border px-4 py-2 rounded-xl rounded-bl-sm flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-text-muted animate-pulse-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-text-muted animate-pulse-dot" style={{ animationDelay: '0.2s' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-text-muted animate-pulse-dot" style={{ animationDelay: '0.4s' }} />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="absolute bottom-0 left-0 right-0 px-4 py-3 border-t border-border bg-surface">
            <div className="flex gap-2">
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !isPending && handleSend()}
                disabled={isPending}
                placeholder={t('type_message')}
                className="flex-1 px-3 py-2 rounded-lg border border-input bg-background text-sm text-foreground placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              />
              <button onClick={() => handleSend()} disabled={isPending} className="p-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50">
                <Send size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default SoleAssistant;
