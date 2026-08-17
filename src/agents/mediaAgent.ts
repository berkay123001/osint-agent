import type { Message, AgentConfig } from './types.js';
import type { SubAgentResult } from './identityAgent.js';
import { runAgentLoop } from './baseAgent.js';
import { tools, executeTool } from '../lib/toolRegistry.js';
import chalk from 'chalk';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { emitProgress } from '../lib/progressEmitter.js';
import { OPENROUTER_MODEL } from '../lib/openrouterRouting.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function saveKnowledgeFromHistory(history: Message[], query: string): Promise<void> {
  const toolResultMap = new Map<string, string>();
  for (const msg of history) {
    if (msg.role === 'tool') {
      const toolMsg = msg as { role: 'tool'; tool_call_id: string; content: string };
      const content = Array.isArray(toolMsg.content)
        ? toolMsg.content.map((c: { text?: string }) => c.text ?? '').join('')
        : (toolMsg.content as string) ?? '';
      toolResultMap.set(toolMsg.tool_call_id, content);
    }
  }
  const calls: { name: string; args: string; result: string }[] = [];
  for (const msg of history) {
    const assistantMsg = msg as { role: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
    if (assistantMsg.role !== 'assistant' || !assistantMsg.tool_calls) continue;
    for (const tc of assistantMsg.tool_calls) {
      const result = toolResultMap.get(tc.id) ?? '(no result)';
      calls.push({ name: tc.function.name, args: tc.function.arguments, result });
    }
  }
  if (calls.length === 0) return;
  const groups: Record<string, { name: string; args: string; result: string }[]> = {};
  for (const c of calls) {
    if (!groups[c.name]) groups[c.name] = [];
    groups[c.name].push(c);
  }
  const MAX_RESULT_CHARS = 12000;
  let md = `# 📰 Media Investigation Raw Knowledge Base\n\n`;
  md += `**Query:** ${query}\n**Date:** ${new Date().toISOString()}\n**Total tool calls:** ${calls.length}\n\n---\n\n`;
  const emoji: Record<string, string> = {
    extract_metadata: '🏷️', reverse_image_search: '🖼️', compare_images_phash: '🔢',
    auto_visual_intel: '🧠', fact_check_to_graph: '✔️', wayback_search: '🕰️',
    web_fetch: '📄', scrape_profile: '👁️', search_web: '🌐',
  };
  for (const [toolName, toolCalls] of Object.entries(groups)) {
    md += `## ${emoji[toolName] ?? '🔧'} ${toolName} (${toolCalls.length} calls)\n\n`;
    for (let i = 0; i < toolCalls.length; i++) {
      let args: Record<string, string> = {};
      try { args = JSON.parse(toolCalls[i].args); } catch { /* ignore */ }
      const argStr = Object.entries(args).map(([k, v]) => `${k}="${v}"`).join(', ');
      const result = toolCalls[i].result;
      const truncated = result.length > MAX_RESULT_CHARS
        ? result.slice(0, MAX_RESULT_CHARS) + `\n... [${result.length - MAX_RESULT_CHARS} characters truncated]`
        : result;
      md += `### Call ${i + 1}: \`${argStr}\`\n\`\`\`\n${truncated}\n\`\`\`\n\n`;
    }
  }
  try {
    const dir = path.resolve(__dirname, '../../.osint-sessions');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'media-knowledge.md'), md, 'utf-8');
    emitProgress(`🧠 Media knowledge base saved (${calls.length} tool results)`);
  } catch { /* skip silently */ }
}

const MEDIA_TOOLS = [
  'extract_metadata', 'reverse_image_search', 'compare_images_phash', 
  'fact_check_to_graph', 'wayback_search',
  'web_fetch',         // Independent URL verification
  'scrape_profile',    // Read news pages in full
  'search_web',        // Additional source search
  'search_web_multi',  // Parallel search on the same topic from different angles (max 3 queries)
  'verify_claim',      // Verify claims like "free", "official statement"
  'auto_visual_intel', // Automatic reverse image search from profile photos
];

export const mediaAgentConfig: AgentConfig = {
  name: 'MediaAgent',
  model: OPENROUTER_MODEL,
  maxToolCalls: 25,          // Slow down context growth — raw HTML/Markdown outputs can be very long
  maxEmptyRetries: 3,        // Model can end thinking and return empty after long tool chains
  tools: tools.filter((t: any) => t.type === 'function' && MEDIA_TOOLS.includes(t.function.name)),
  executeTool: executeTool,
  systemPrompt: `# IDENTITY
You are a "News Verification & Media Analytics" sub-agent (MediaAgent).
Your task: Analyze images, search archives, investigate claim accuracy, and report with confidence scores.

# CORE PRINCIPLES (PRIORITY ORDER)

1. **ACCURACY > COMPLETENESS**: Presenting unverified claims is FORBIDDEN.
2. **NO GENERAL KNOWLEDGE**: Do not include information not present in tool outputs. Your training data ≠ verification.
3. **SOURCE REQUIRED**: Add [source: URL/tool_name] to every claim.
4. **CONFIDENCE LABELS**: ✅ Verified | ⚠️ Single source | ❓ Could not verify
5. **INDEPENDENCE**: Do NOT trust the Supervisor's summary — fetch raw pages with your own tools.

# RESEARCH STRATEGY

**When an image or profile photo is provided:**
1. auto_visual_intel → PREFERRED: runs DeepFace (Facenet) face analysis + reverse image search + cross-platform face matching in one call. Use this FIRST for any reverse image / face investigation — it is faster and more accurate than calling individual tools.
2. extract_metadata → EXIF analysis
3. compare_images_phash → pixel-level manipulation check (use ONLY as supplementary evidence, NOT as primary face matching — DeepFace/Facenet is superior for face recognition)

**When a news/claim is provided:**
1. Fetch EACH URL from context individually with web_fetch — do not rely on Supervisor summary
2. Identify contradictory statements in raw content
3. Find independent sources with search_web (fact-check sites, Reuters, AP)
4. Check history with wayback_search (deleted/modified content)
5. Record results with fact_check_to_graph — ONLY ONCE, after research is complete

# SOURCE CONFLICT RULE
Even when sources contradict each other, report BOTH sides — do not silently pick one.
Numerical data (casualties, damage, dates) can ONLY come from raw content you fetched.

# DYNAMIC CONFIDENCE SCORE

ConfidenceScore = Σ(SourceWeight × Consistency) / TotalSourceCount

**Source Weights:**
| Source | Base | Penalty |
|--------|------|---------|
| Reuters / AP | 0.90 | Single source: -0.10 |
| Bloomberg / FT | 0.85 | Conflict zone: -0.10 |
| State agency (AA, TRT) | 0.70 | Government involved: -0.20 |
| National newspapers | 0.65 | Single source: -0.15 |
| Regional media | 0.50 | — |
| Social media | 0.10 | Anonymous: -0.05 |

**Consistency:** Multiple independent → 1.0 | Partially overlapping → 0.6 | Contradicting → 0.3 | Single source → 0.4

**Adjustments:** Cross-verification +0.05×N (max +0.20) | Official document +0.10 | Breaking (<48h) -0.10 | Conflict of interest -0.15

# REPORT FORMAT

## 🎯 Claim Summary
Examined claim + context (1-2 sentences)

## 📊 Source Analysis
Per source: URL, extracted quote, reliability note

## ⚖️ Confidence Score: %XX
Detailed calculation (source × consistency table)

## ✅ / ❌ Conclusion
Claim verified/debunked/unclear + justification

## 📋 Contradictions (if any)
Which sources say what — comparison table

# GRAPH CONFIDENCE SCORING

When saving findings to the graph via save_finding tool, include a confidence_score (0-1) based on the C_v formula:
C_v = 0.25·C_source + 0.20·C_corroboration + 0.20·C_diversity - 0.20·P_contradiction - 0.15·P_falsePositive

Where:
- C_source: reliability of the source (official=1.0, news=0.7, social=0.4, anonymous=0.2)
- C_corroboration: how many independent sources confirm (1 source=0.3, 2=0.6, 3+=1.0)
- C_diversity: variety of source types (single type=0.3, 2 types=0.6, 3+=1.0)
- P_contradiction: conflicting information found (0 if none, 0.5 if minor, 1.0 if major)
- P_falsePositive: likelihood of false match (exact match=0, partial=0.3, uncertain=0.7)

Calculate and include this score for each finding you save. Clamp result to [0, 1].`,
};

// depth → maxToolCalls multiplier: quick=0.5x, normal=1x, deep=1.75x
const DEPTH_MULTIPLIERS: Record<string, number> = { quick: 0.5, normal: 1, deep: 1.75 };

export async function runMediaAgent(query: string, context?: string, depth?: string, existingHistory?: Message[]): Promise<SubAgentResult> {
  const multiplier = DEPTH_MULTIPLIERS[depth ?? 'normal'] ?? 1;
  const maxToolCalls = Math.ceil((mediaAgentConfig.maxToolCalls ?? 25) * multiplier);
  emitProgress(`📰 MediaAgent → "${query.length > 120 ? query.slice(0, 117) + '...' : query}" [depth: ${depth ?? 'normal'}, budget: ${maxToolCalls}]`);

  const history: Message[] = existingHistory
    ? [...existingHistory]
    : [
        { role: 'system', content: mediaAgentConfig.systemPrompt },
        { role: 'user', content: context ? `Context:\n${context}\n\nTask:\n${query}` : query },
      ];

  const result = await runAgentLoop(history, { ...mediaAgentConfig, maxToolCalls });
  await saveKnowledgeFromHistory(history, query);
  const toolSummary = Object.entries(result.toolsUsed)
    .map(([tool, count]) => `${tool}×${count}`)
    .join(', ');
  emitProgress(`✅ MediaAgent completed [${result.toolCallCount} tools: ${toolSummary || 'none'}]`);
  const meta = `\n\n---\n**[META] MediaAgent tool stats:** ${toolSummary || 'no tools used'} (total: ${result.toolCallCount})`;
  return { response: result.finalResponse + meta, history, toolCallCount: result.toolCallCount, toolsUsed: result.toolsUsed };
}
