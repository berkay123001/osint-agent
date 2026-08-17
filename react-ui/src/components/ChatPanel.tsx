import { useEffect, useRef, useState, useCallback, type KeyboardEvent } from 'react';
import type { ChatMessage } from '../types';
import { MessageBubble } from './MessageBubble';
import { WelcomeScreen } from './WelcomeScreen';

interface Props {
  messages: ChatMessage[];
  isProcessing: boolean;
  onSend: (text: string) => void;
  fullPage?: boolean;
}

export function ChatPanel({ messages, isProcessing, onSend, fullPage }: Props) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, isProcessing]);

  const resize = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, []);

  const submit = useCallback(() => {
    const v = text.trim();
    if (!v || isProcessing) return;
    onSend(v);
    setText('');
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.style.height = 'auto';
        taRef.current.focus();
      }
    });
  }, [text, isProcessing, onSend]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <section className={`panel chat-panel${fullPage ? ' full-page' : ''}`}>
      <div className="panel-head">
        <h2 className="panel-title">Research Console</h2>
        <span className="panel-meta">
          {messages.length > 0 ? `${messages.length} mesaj` : 'Hazır'}
        </span>
      </div>

      <div className={`messages${fullPage ? ' messages-wide' : ''}`} ref={listRef}>
        {messages.length === 0 ? (
          <WelcomeScreen onSelect={onSend} disabled={isProcessing} />
        ) : (
          <div className="messages-inner">
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
            {isProcessing && (
              <div className="typing">
                <div className="typing-dots">
                  <span /><span /><span />
                </div>
                <span>Ajanlar çalışıyor…</span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="composer">
        <div className={`composer-box${fullPage ? ' composer-wide' : ''}`}>
          <textarea
            ref={taRef}
            rows={1}
            value={text}
            placeholder="Araştırma sorgunuzu yazın…"
            disabled={isProcessing}
            onChange={(e) => {
              setText(e.target.value);
              resize();
            }}
            onKeyDown={onKey}
          />
          <button
            type="button"
            className="send-btn"
            disabled={isProcessing || !text.trim()}
            onClick={submit}
            title="Gönder"
          >
            <span className="material-symbols-outlined">send</span>
          </button>
        </div>
        <div className="composer-hint">
          <kbd>Enter</kbd> gönder · <kbd>Shift</kbd>+<kbd>Enter</kbd> yeni satır
        </div>
      </div>
    </section>
  );
}
