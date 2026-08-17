import { useCallback, useReducer, useState } from 'react';
import './styles/index.css';

import type {
  AgentKey,
  AgentStatus,
  AppView,
  ChatMessage,
  FeedItem,
  SSEEvent,
  TelemetrySummary,
  ToolCallRecord,
  ConnStatus,
} from './types';
import { useSSE, apiUrl } from './hooks/useSSE';
import { Header } from './components/Header';
import { NavRail } from './components/NavRail';
import { ChatPanel } from './components/ChatPanel';
import { SessionMap } from './components/SessionMap';
import { KnowledgeGraph } from './components/KnowledgeGraph';
import { ToolCallPanel } from './components/ToolCallPanel';
import { LiveFeed } from './components/LiveFeed';
import { OpsDashboard } from './components/OpsDashboard';
import { ViewShell } from './components/ViewShell';

interface AppState {
  messages: ChatMessage[];
  feedItems: FeedItem[];
  tools: ToolCallRecord[];
  telemetry: TelemetrySummary;
  isProcessing: boolean;
  connectionStatus: ConnStatus;
  agents: AgentStatus[];
  graphDirty: boolean;
  sessionId: string | null;
}

const EMPTY_TELEMETRY: TelemetrySummary = {
  calls: 0,
  errors: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  pricedCalls: 0,
  lastModel: null,
  lastLatencyMs: null,
  lastContextPct: null,
  lastInputTokens: null,
  lastInputEstimated: false,
  lastContextLimit: null,
};

const AGENTS: AgentStatus[] = [
  { key: 'supervisor', label: 'Coordinator', active: false },
  { key: 'identity', label: 'Identity', active: false },
  { key: 'media', label: 'Media', active: false },
  { key: 'academic', label: 'Academic', active: false },
  { key: 'strategy', label: 'Strategy', active: false },
];

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function detectAgents(msg: string, agents: AgentStatus[]): AgentStatus[] {
  const lower = msg.toLowerCase();
  const hits: AgentKey[] = [];
  if (/supervisor|coordinator|yönlendir/.test(lower)) hits.push('supervisor');
  if (/identity/.test(lower)) hits.push('identity');
  if (/media/.test(lower)) hits.push('media');
  if (/academic/.test(lower)) hits.push('academic');
  if (/strategy/.test(lower)) hits.push('strategy');
  if (hits.length === 0) return agents;
  return agents.map((a) => ({
    ...a,
    active: hits.includes(a.key) ? true : a.active,
  }));
}

type Action =
  | { type: 'CONNECTED' }
  | { type: 'DISCONNECTED' }
  | { type: 'RESET' }
  | { type: 'STATUS'; processing: boolean }
  | { type: 'USER_MSG'; content: string }
  | { type: 'RESPONSE'; content: string }
  | { type: 'PROGRESS'; msg: string; ts: string }
  | { type: 'DETAIL'; toolName: string; output: string; toolCallId?: string; ts: string }
  | { type: 'TELEMETRY'; msg: string; ts: string; summary: TelemetrySummary }
  | { type: 'TELEMETRY_ONLY'; msg: string; ts: string }
  | { type: 'INIT'; processing: boolean; telemetry?: TelemetrySummary; sessionId?: string }
  | { type: 'GRAPH_DIRTY' }
  | { type: 'GRAPH_CLEAN' };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'CONNECTED':
      return { ...state, connectionStatus: 'connected' };
    case 'DISCONNECTED':
      return { ...state, connectionStatus: 'disconnected' };
    case 'RESET':
      return {
        ...state,
        messages: [],
        feedItems: [],
        tools: [],
        telemetry: EMPTY_TELEMETRY,
        isProcessing: false,
        agents: AGENTS.map((a) => ({ ...a, active: false })),
        graphDirty: true,
      };
    case 'STATUS':
      return {
        ...state,
        isProcessing: action.processing,
        agents: action.processing
          ? state.agents
          : state.agents.map((a) => ({ ...a, active: false })),
      };
    case 'USER_MSG': {
      const msg: ChatMessage = {
        id: makeId(),
        role: 'user',
        content: action.content,
        timestamp: new Date(),
      };
      return { ...state, messages: [...state.messages, msg], graphDirty: true };
    }
    case 'RESPONSE': {
      if (!action.content) return state;
      const msg: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: action.content,
        timestamp: new Date(),
      };
      return {
        ...state,
        messages: [...state.messages, msg],
        isProcessing: false,
        graphDirty: true,
        agents: state.agents.map((a) => ({ ...a, active: false })),
      };
    }
    case 'PROGRESS': {
      const item: FeedItem = {
        id: makeId(),
        type: 'progress',
        msg: action.msg,
        ts: action.ts,
      };
      return {
        ...state,
        feedItems: [...state.feedItems, item].slice(-500),
        agents: detectAgents(action.msg, state.agents),
      };
    }
    case 'DETAIL': {
      const feedItem: FeedItem = {
        id: makeId(),
        type: 'detail',
        msg: action.toolName,
        ts: action.ts,
        toolName: action.toolName,
        toolCallId: action.toolCallId,
        output: action.output,
      };
      const toolRecord: ToolCallRecord = {
        id: makeId(),
        toolName: action.toolName,
        output: action.output,
        timestamp: action.ts,
      };
      return {
        ...state,
        feedItems: [...state.feedItems, feedItem].slice(-500),
        tools: [...state.tools, toolRecord].slice(-200),
        graphDirty: true,
      };
    }
    case 'TELEMETRY': {
      const item: FeedItem = {
        id: makeId(),
        type: 'telemetry',
        msg: action.msg,
        ts: action.ts,
      };
      return {
        ...state,
        feedItems: [...state.feedItems, item].slice(-500),
        telemetry: action.summary,
      };
    }
    case 'TELEMETRY_ONLY': {
      const item: FeedItem = {
        id: makeId(),
        type: 'telemetry',
        msg: action.msg,
        ts: action.ts,
      };
      return { ...state, feedItems: [...state.feedItems, item].slice(-500) };
    }
    case 'INIT':
      return {
        ...state,
        connectionStatus: 'connected',
        isProcessing: action.processing,
        telemetry: action.telemetry ?? state.telemetry,
        sessionId: action.sessionId ?? state.sessionId,
        graphDirty: true,
      };
    case 'GRAPH_DIRTY':
      return { ...state, graphDirty: true };
    case 'GRAPH_CLEAN':
      return { ...state, graphDirty: false };
    default:
      return state;
  }
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, {
    messages: [],
    feedItems: [],
    tools: [],
    telemetry: EMPTY_TELEMETRY,
    isProcessing: false,
    connectionStatus: 'connecting',
    agents: AGENTS,
    graphDirty: true,
    sessionId: null,
  });
  const [view, setView] = useState<AppView>('research');

  const tsNow = () => new Date().toTimeString().slice(0, 8);

  const handleSSEEvent = useCallback((event: SSEEvent) => {
    switch (event.type) {
      case 'init':
        dispatch({
          type: 'INIT',
          processing: event.processing,
          telemetry: event.telemetry,
          sessionId: event.sessionId,
        });
        for (const rev of event.replayEvents ?? []) {
          if (rev.type === 'progress') {
            dispatch({ type: 'PROGRESS', msg: rev.msg, ts: rev.ts });
          } else if (rev.type === 'detail') {
            dispatch({
              type: 'DETAIL',
              toolName: rev.toolName,
              output: rev.output,
              toolCallId: rev.toolCallId,
              ts: tsNow(),
            });
          } else if (rev.type === 'telemetry') {
            dispatch({ type: 'TELEMETRY_ONLY', msg: rev.msg, ts: rev.ts });
          }
        }
        break;
      case 'progress':
        dispatch({ type: 'PROGRESS', msg: event.msg, ts: event.ts });
        break;
      case 'detail':
        dispatch({
          type: 'DETAIL',
          toolName: event.toolName,
          output: event.output,
          toolCallId: event.toolCallId,
          ts: tsNow(),
        });
        break;
      case 'telemetry':
        if (event.summary) {
          dispatch({
            type: 'TELEMETRY',
            msg: event.msg,
            ts: event.ts,
            summary: event.summary,
          });
        } else {
          dispatch({ type: 'TELEMETRY_ONLY', msg: event.msg, ts: event.ts });
        }
        break;
      case 'user_message':
        break;
      case 'response':
        dispatch({ type: 'RESPONSE', content: event.content });
        break;
      case 'status':
        dispatch({ type: 'STATUS', processing: event.processing });
        break;
      case 'error':
        dispatch({ type: 'DISCONNECTED' });
        dispatch({ type: 'PROGRESS', msg: `⚠ ${event.message}`, ts: tsNow() });
        break;
      case 'reset':
        dispatch({ type: 'RESET' });
        break;
      case 'session_graph_dirty':
        dispatch({ type: 'GRAPH_DIRTY' });
        break;
    }
  }, []);

  useSSE(handleSSEEvent);

  const sendMessage = useCallback(async (text: string) => {
    dispatch({ type: 'USER_MSG', content: text });
    dispatch({ type: 'STATUS', processing: true });
    dispatch({
      type: 'PROGRESS',
      msg: `→ ${text.slice(0, 100)}${text.length > 100 ? '…' : ''}`,
      ts: tsNow(),
    });

    try {
      const res = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        dispatch({
          type: 'PROGRESS',
          msg: `✗ ${err.error ?? res.statusText}`,
          ts: tsNow(),
        });
        dispatch({ type: 'STATUS', processing: false });
      }
    } catch (e) {
      dispatch({
        type: 'PROGRESS',
        msg: `✗ Ağ hatası: ${(e as Error).message}`,
        ts: tsNow(),
      });
      dispatch({ type: 'STATUS', processing: false });
    }
  }, []);

  const resetSession = useCallback(async () => {
    try {
      await fetch(apiUrl('/api/reset'), { method: 'POST' });
    } catch {
      dispatch({ type: 'RESET' });
    }
  }, []);

  const badges = {
    arsenal: state.tools.length,
    signals: state.feedItems.length,
    research: state.messages.length,
  };

  return (
    <div className="app">
      <div className="app-bg" aria-hidden />
      <div className={`processing-bar${state.isProcessing ? ' on' : ''}`} />

      <Header
        connectionStatus={state.connectionStatus}
        isProcessing={state.isProcessing}
        agents={state.agents}
        onReset={resetSession}
        view={view}
      />

      <div className="app-body">
        <NavRail
          active={view}
          onChange={setView}
          badges={badges}
          processing={state.isProcessing}
        />

        <main className="view-area">
          {view === 'research' && (
            <ChatPanel
              messages={state.messages}
              isProcessing={state.isProcessing}
              onSend={sendMessage}
              fullPage
            />
          )}

          {view === 'network' && (
            <ViewShell
              title="Session Network"
              subtitle="Bu oturumdaki ajan · araç · entity bağlantıları"
              icon="hub"
              actions={
                <button
                  type="button"
                  className="btn"
                  onClick={() => dispatch({ type: 'GRAPH_DIRTY' })}
                >
                  <span className="material-symbols-outlined">sync</span>
                  Sync
                </button>
              }
            >
              <SessionMap
                dirty={state.graphDirty}
                active={view === 'network'}
                onClean={() => dispatch({ type: 'GRAPH_CLEAN' })}
                fullscreen
              />
            </ViewShell>
          )}

          {view === 'knowledge' && (
            <ViewShell
              title="Knowledge Graph"
              subtitle="Neo4j kalıcı istihbarat grafı"
              icon="account_tree"
            >
              <KnowledgeGraph />
            </ViewShell>
          )}

          {view === 'arsenal' && (
            <ViewShell
              title="Arsenal"
              subtitle={`${state.tools.length} araç çağrısı bu oturumda`}
              icon="construction"
            >
              <div className="page-scroll">
                <ToolCallPanel tools={state.tools} dense={false} />
              </div>
            </ViewShell>
          )}

          {view === 'signals' && (
            <ViewShell
              title="Live Signals"
              subtitle="Gerçek zamanlı ajan ve tool akışı"
              icon="sensors"
            >
              <div className="page-scroll signals-page">
                <LiveFeed items={state.feedItems} />
              </div>
            </ViewShell>
          )}

          {view === 'ops' && (
            <ViewShell
              title="Operations"
              subtitle="LLM telemetri · ajan filosu · performans"
              icon="monitoring"
            >
              <div className="page-scroll">
                <OpsDashboard
                  telemetry={state.telemetry}
                  agents={state.agents}
                  tools={state.tools}
                  feedItems={state.feedItems}
                  isProcessing={state.isProcessing}
                  sessionId={state.sessionId}
                  messageCount={state.messages.length}
                />
              </div>
            </ViewShell>
          )}
        </main>
      </div>
    </div>
  );
}
