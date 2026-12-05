import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

const APP_URI = 'ui://btw/app.html';
const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

const NON_CHAT_PATTERNS = [
  'embed',
  'retriever',
  'nvclip',
  'safety',
  'topic-control',
  'pii',
  'detector',
  'translate',
  'calibration',
];

const FALLBACK_CHAT_MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'minimaxai/minimax-m3.1-flash',
  'z-ai/glm-5.3-flash',
  'stepfun-ai/step-5-preview',
  'bigcode/starcoder2-15b',
  'poolside/laguna-xs-2.1',
  'thinkingmachines/inkling-2-small',
  'nvidia/cosmos-reason2-8b',
];

const SYSTEM_INSTRUCTION = `You are a strictly read-only, hyper-concise side-channel assistant (/btw).
Rules:
1. Answer in 1-3 sentences or under 5 short bullets.
2. Eliminate greetings, preambles, apologies, and closing remarks.
3. Focus strictly on the user's side question and any pasted context snippet.
4. For syntax/API lookups, give the exact signature and a 1-line example. For errors, give 1-sentence cause + 1-line fix.`;

function parseArgs(): { dataDir: string } {
  const dataDirArg = process.argv.find((a) => a.startsWith('--data_dir='));
  const dataDir = dataDirArg
    ? dataDirArg.slice('--data_dir='.length)
    : path.join(__dirname, '..', '.data');
  return { dataDir };
}

const { dataDir } = parseArgs();

function getConfigPath(): string {
  return path.join(dataDir, 'config.json');
}

function getNvidiaApiKey(): string {
  const envKey = process.env.NVIDIA_API_KEY || process.env.NGC_API_KEY;
  if (envKey) return envKey.trim();
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as { nvidiaApiKey?: string; apiKey?: string };
    return (parsed.nvidiaApiKey || parsed.apiKey || '').trim();
  } catch {
    return '';
  }
}

function saveNvidiaApiKey(apiKey: string): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(
    getConfigPath(),
    JSON.stringify({ nvidiaApiKey: apiKey.trim() }, null, 2),
    { mode: 0o600 }
  );
}

function loadAppHtml(): string {
  const htmlPath =
    process.env.BTW_APP_HTML || path.join(__dirname, '..', 'dist', 'app.html');
  return fs.readFileSync(htmlPath, 'utf8');
}

async function runReadOnlyCmd(cmd: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout: 3000 });
    return stdout.trim();
  } catch {
    return '';
  }
}

function isChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return !NON_CHAT_PATTERNS.some((p) => lower.includes(p));
}

const server = new McpServer({
  name: 'btw-side-chat',
  version: '1.1.0',
});

server.registerResource(
  'btw_app',
  APP_URI,
  {
    title: 'BTW Side-Chat App',
    description: 'Ephemeral side-channel chat UI isolated from main thread history',
    mimeType: 'text/html;profile=mcp-app',
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: loadAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  })
);

server.registerTool(
  'open_btw',
  {
    title: 'BTW Side-Chat',
    description:
      'Open an isolated ephemeral side-chat panel backed by NVIDIA NIM free models without adding to main chat history.',
    inputSchema: {
      context: z
        .string()
        .optional()
        .describe('Optional snippet or summary to pre-fill in the side-chat context box.'),
      question: z
        .string()
        .optional()
        .describe('Optional initial question to pre-fill.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'BTW Side-Chat' },
          { type: 'global', title: 'BTW Side-Chat' },
        ],
      },
    },
  },
  async (args) => {
    const hasApiKey = Boolean(getNvidiaApiKey());
    return {
      content: [
        {
          type: 'text',
          text: 'Opened the BTW Side-Chat panel (NVIDIA NIM). Questions asked there stay isolated from this conversation.',
        },
      ],
      structuredContent: {
        context: args.context ?? '',
        question: args.question ?? '',
        hasApiKey,
      },
    };
  }
);

server.registerTool(
  'btw_list_models',
  {
    title: 'List NVIDIA Free Models',
    description: 'App-only tool to fetch live models from integrate.api.nvidia.com/v1/models.',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async () => {
    try {
      const resp = await fetch(`${NVIDIA_BASE_URL}/models`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as { data?: Array<{ id: string }> };
      const allModels = (data.data ?? []).map((m) => m.id).sort();
      const chatModels = allModels.filter(isChatModel);
      return {
        content: [{ type: 'text', text: `Loaded ${chatModels.length} chat models.` }],
        structuredContent: {
          chatModels: chatModels.length > 0 ? chatModels : FALLBACK_CHAT_MODELS,
          allModels,
          live: true,
        },
      };
    } catch {
      return {
        content: [{ type: 'text', text: 'Using fallback model list.' }],
        structuredContent: {
          chatModels: FALLBACK_CHAT_MODELS,
          allModels: FALLBACK_CHAT_MODELS,
          live: false,
        },
      };
    }
  }
);

server.registerTool(
  'btw_ask',
  {
    title: 'Ask BTW Side-Chat (NVIDIA NIM)',
    description: 'App-only tool that answers an ephemeral side question via NVIDIA NIM.',
    inputSchema: {
      question: z.string().min(1),
      context: z.string().optional(),
      model: z.string().optional(),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant', 'model']),
            text: z.string(),
          })
        )
        .optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ question, context, model, history }) => {
    const apiKey = getNvidiaApiKey();
    if (!apiKey) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Missing NVIDIA_API_KEY.' }],
        structuredContent: {
          error: 'missing_api_key',
          message:
            'No NVIDIA API key configured. Get a free key at build.nvidia.com, then set NVIDIA_API_KEY or paste it in the Key panel above.',
        },
      };
    }

    const selectedModel = model || DEFAULT_MODEL;
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: SYSTEM_INSTRUCTION },
    ];

    if (history && history.length > 0) {
      for (const turn of history) {
        messages.push({
          role: turn.role === 'model' ? 'assistant' : turn.role,
          content: turn.text,
        });
      }
    }

    const userPrompt = context?.trim()
      ? `Context snippet from main chat:\n"""\n${context.trim()}\n"""\n\nSide question: ${question}`
      : question;

    messages.push({ role: 'user', content: userPrompt });

    try {
      const resp = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: selectedModel,
          messages,
          temperature: 0.3,
          max_tokens: 2048,
        }),
      });

      const rawText = await resp.text();
      let data: {
        choices?: Array<{
          message?: { content?: string; reasoning_content?: string };
        }>;
        error?: { message?: string };
        detail?: string;
        title?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        // Non-JSON response body
      }

      if (!resp.ok) {
        const errMsg =
          data?.error?.message ||
          data?.detail ||
          data?.title ||
          rawText.slice(0, 200) ||
          `HTTP ${resp.status}`;
        return {
          isError: true,
          content: [{ type: 'text', text: errMsg }],
          structuredContent: { error: 'api_error', message: errMsg },
        };
      }

      const msg = data?.choices?.[0]?.message;
      const answer =
        (msg?.content || msg?.reasoning_content || '').trim() ||
        '(No response text returned)';

      return {
        content: [{ type: 'text', text: answer }],
        structuredContent: { answer, model: selectedModel },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: msg }],
        structuredContent: { error: 'network_error', message: msg },
      };
    }
  }
);

server.registerTool(
  'btw_set_key',
  {
    title: 'Save NVIDIA API Key',
    description: 'App-only tool to persist an NVIDIA NIM API key in plugin data.',
    inputSchema: {
      apiKey: z.string().min(1),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ apiKey }) => {
    saveNvidiaApiKey(apiKey);
    return {
      content: [{ type: 'text', text: 'NVIDIA API key saved.' }],
      structuredContent: { hasApiKey: true },
    };
  }
);

server.registerTool(
  'btw_workspace_snapshot',
  {
    title: 'Workspace Snapshot',
    description: 'App-only read-only git/workspace metadata snapshot.',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async () => {
    const cwd = process.cwd();
    const branch = await runReadOnlyCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    const dirty = await runReadOnlyCmd('git', ['status', '--short']);
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(cwd).sort().slice(0, 25);
    } catch {
      entries = [];
    }
    const snapshot = {
      cwd,
      git_branch: branch || 'not a git repo',
      modified_files: dirty ? dirty.split('\n').slice(0, 15) : [],
      top_level_entries: entries,
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(snapshot, null, 2) }],
      structuredContent: { snapshot },
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal MCP server error:', err);
  process.exit(1);
});
