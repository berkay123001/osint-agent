import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '../types';

interface Props {
  message: ChatMessage;
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MessageBubble({ message }: Props) {
  const isUser = message.role === 'user';

  return (
    <div className={`msg ${message.role}`}>
      <div className="msg-avatar">
        <span className="material-symbols-outlined">
          {isUser ? 'person' : 'psychology'}
        </span>
      </div>
      <div className="msg-col">
        <div className="msg-meta">
          {isUser ? 'Siz' : 'Agent'} · {formatTime(message.timestamp)}
        </div>
        <div className="msg-bubble">
          {isUser ? (
            message.content
          ) : (
            <div className="md">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
