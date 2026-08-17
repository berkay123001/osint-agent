export type SSEEventType =
  | 'init'
  | 'progress'
  | 'detail'
  | 'telemetry'
  | 'user_message'
  | 'response'
  | 'status'
  | 'error'
  | 'reset'
  | 'session_graph_dirty';

export interface TelemetrySummary {
  calls: number;
  errors: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  pricedCalls: number;
  lastModel: string | null;
  lastLatencyMs: number | null;
  lastContextPct: number | null;
  lastInputTokens: number | null;
  lastInputEstimated: boolean;
  lastContextLimit: number | null;
}

export interface SSEInitEvent {
  type: 'init';
  sessionId: string;
  processing: boolean;
  messageCount: number;
  telemetry: TelemetrySummary;
  replayEvents: SSEReplayEvent[];
}

export interface SSEProgressEvent {
  type: 'progress';
  msg: string;
  ts: string;
}

export interface SSEDetailEvent {
  type: 'detail';
  toolName: string;
  toolCallId?: string;
  output: string;
}

export interface SSETelemetryEvent {
  type: 'telemetry';
  msg: string;
  ts: string;
  telemetry?: Record<string, unknown>;
  summary?: TelemetrySummary;
}

export interface SSEStatusEvent {
  type: 'status';
  processing: boolean;
}

export interface SSEResponseEvent {
  type: 'response';
  content: string;
}

export interface SSEUserMessageEvent {
  type: 'user_message';
  content: string;
}

export interface SSEErrorEvent {
  type: 'error';
  message: string;
}

export interface SSEResetEvent {
  type: 'reset';
  sessionId: string;
}

export type SSEReplayEvent =
  | SSEProgressEvent
  | SSEDetailEvent
  | { type: 'telemetry'; msg: string; ts: string };

export type SSEEvent =
  | SSEInitEvent
  | SSEProgressEvent
  | SSEDetailEvent
  | SSETelemetryEvent
  | SSEStatusEvent
  | SSEResponseEvent
  | SSEUserMessageEvent
  | SSEErrorEvent
  | SSEResetEvent
  | { type: 'session_graph_dirty' };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

export type FeedItemType = 'progress' | 'telemetry' | 'detail' | 'system';

export interface FeedItem {
  id: string;
  type: FeedItemType;
  msg: string;
  ts: string;
  toolName?: string;
  toolCallId?: string;
  output?: string;
}

export interface ToolCallRecord {
  id: string;
  toolName: string;
  output: string;
  timestamp: string;
}

export type AgentKey = 'supervisor' | 'identity' | 'media' | 'academic' | 'strategy';

export interface AgentStatus {
  key: AgentKey;
  label: string;
  active: boolean;
}

export interface GraphNode {
  id: string;
  label: string;
  type?: string;
  group?: string;
}

export interface GraphLink {
  source: string;
  target: string;
  label?: string;
}

export interface SessionGraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export type ConnStatus = 'connecting' | 'connected' | 'disconnected';

/** Top-level app views / tabs */
export type AppView =
  | 'research'
  | 'network'
  | 'knowledge'
  | 'arsenal'
  | 'signals'
  | 'ops';

export interface NavItem {
  id: AppView;
  icon: string;
  label: string;
  hint: string;
}
