import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Box,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Terminal,
  Upload,
  Wand2,
  Wifi,
  XCircle,
} from 'lucide-react';
import type { EngineEntity } from '../types/engine';
import type { EngineAction } from '../utils/sceneActionExecutor';

type AiProvider = 'gemini' | 'claude' | 'codex' | 'opencode' | 'local';
type TestableProvider = 'gemini' | 'claude' | 'codex' | 'opencode' | 'tripo3d';
type DrawerSubTab = 'assist' | 'accounts' | 'tripo' | 'mcp';

interface AiStatusResponse {
  providers: {
    gemini: boolean;
    claude: boolean;
    codex: boolean;
    opencode: boolean;
    tripo3d: boolean;
    localConfigured: boolean;
  };
  envKeys?: {
    gemini: boolean;
    claude: boolean;
    codex: boolean;
    opencode: boolean;
    tripo3d: boolean;
  };
  oauth?: {
    openrouter: boolean;
    github: boolean;
    githubLogin: string | null;
    custom: boolean;
    githubConfigured: boolean;
    customConfigured: boolean;
    callbackUrl: string;
  };
  localModelDefault: string;
  cliAvailable: {
    claude: boolean;
    codex: boolean;
    opencode: boolean;
    ollama: boolean;
  };
}

interface AiStudioDrawerProps {
  projectName: string;
  mode: '3D' | '2D';
  entities: EngineEntity[];
  bridgeConnected: boolean;
  onApplyActions: (actions: EngineAction[], sourceLabel: string) => void;
  onImportTripoGlb: (name: string, buffer: ArrayBuffer) => Promise<void>;
  onLog: (msg: string, level?: 'Info' | 'Warning' | 'Error') => void;
}

const PROVIDER_MODELS: Record<AiProvider, { label: string; defaultModel: string }> = {
  gemini: { label: 'Gemini', defaultModel: 'gemini-4-hydrogen' },
  claude: { label: 'Claude', defaultModel: 'claude-sonnet-4-20250514' },
  codex: { label: 'Codex (OpenAI)', defaultModel: 'gpt-4o' },
  opencode: { label: 'OpenCode', defaultModel: 'big-pickle' },
  local: { label: 'IA Local', defaultModel: 'llama3.2' },
};

const ALLOWED_LOCAL_ACTION_TYPES = new Set<EngineAction['type']>([
  'spawn_entity',
  'update_entity',
  'delete_entity',
  'set_bone_pose',
  'create_animation',
  'create_script',
  'set_material_fx',
  'import_tripo_model',
]);

const KODA_LOCAL_SYSTEM_PROMPT = `Você é o arquiteto especialista da Koda Game Dev Engine (C++20 / DirectX 11 / WebGPU / Three.js).
Ajude o desenvolvedor em português claro a criar jogos 2D/3D, scripts (C#, Kotlin JNI ou C++), materiais PBR e animações com ossos.
Se precisar alterar a cena, inclua AO FINAL exatamente um bloco JSON dentro de \`\`\`koda-actions ... \`\`\` com um array de ações válidas:
- { "type": "spawn_entity", "payload": { "kind": "Rig3D" | "Mesh3D" | "Sprite2D" | "Camera" | "PointLight", "primitive": "Cube" | "Sphere" | "Plane" | "Cylinder" | "Cone", "name": "Nome", "position": {"x":0,"y":0,"z":0}, "scale": {"x":1,"y":1,"z":1}, "color": "#3B82F6", "mechanicPreset": "None" | "Brawler3D" | "ZombieEnemy" | "SpiderEnemy" | "CollectibleSpin" | "Patrol" } }
- { "type": "update_entity", "payload": { "targetName": "Nome", "position": {"x":0,"y":0,"z":0}, "rotation": {"x":0,"y":0,"z":0}, "scale": {"x":1,"y":1,"z":1}, "color": "#FFFFFF", "playClipOnStart": true } }
- { "type": "set_bone_pose", "payload": { "targetName": "Nome", "bones": { "spine": {"rotation":{"x":15,"y":0,"z":0}} } } }
- { "type": "create_animation", "payload": { "targetName": "Nome", "clipName": "Golpe", "duration": 1.0, "loop": true, "playClipOnStart": true, "keyframes": [] } }
- { "type": "set_material_fx", "payload": { "targetName": "Nome", "metallic": 0.8, "roughness": 0.25, "emissiveColor": "#38BDF8", "emissiveIntensity": 1.4, "effectPreset": "PulseAura" } }
- { "type": "create_script", "payload": { "name": "MeuScript", "language": "CSharp_Mono", "code": "// código" } }`;

function extractKodaActionsClient(text: string): EngineAction[] {
  const match = text.match(/```koda-actions\s*([\s\S]*?)```/i);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1].trim());
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EngineAction =>
        Boolean(
          item &&
            typeof item === 'object' &&
            ALLOWED_LOCAL_ACTION_TYPES.has((item as EngineAction).type) &&
            (item as EngineAction).payload &&
            typeof (item as EngineAction).payload === 'object'
        )
    );
  } catch {
    return [];
  }
}

export const AiStudioDrawer: React.FC<AiStudioDrawerProps> = ({
  projectName,
  mode,
  entities,
  bridgeConnected,
  onApplyActions,
  onImportTripoGlb,
  onLog,
}) => {
  const [subTab, setSubTab] = useState<DrawerSubTab>('assist');
  const [status, setStatus] = useState<AiStatusResponse | null>(null);

  // Assistente IA
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [localPreset, setLocalPreset] = useState<'ollama' | 'lmstudio'>('ollama');
  const [customModel, setCustomModel] = useState<string>('');
  const [prompt, setPrompt] = useState<string>('');
  const [autoApply, setAutoApply] = useState<boolean>(true);
  const [assistLoading, setAssistLoading] = useState<boolean>(false);
  const [assistReply, setAssistReply] = useState<string>('');
  const [pendingActions, setPendingActions] = useState<EngineAction[]>([]);
  const [assistError, setAssistError] = useState<string | null>(null);

  // Contas & Conexões (OAuth + .env Tests + IA Local no PC)
  const [oauthBusy, setOauthBusy] = useState<'openrouter' | 'github' | 'custom' | null>(null);
  const [oauthFeedback, setOauthFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingProvider, setTestingProvider] = useState<TestableProvider | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<TestableProvider, { ok: boolean; source?: string; text: string }>>
  >({});
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [localDetecting, setLocalDetecting] = useState<boolean>(false);
  const [localDetectMsg, setLocalDetectMsg] = useState<string | null>(null);

  // Tripo 3D
  const [tripoPrompt, setTripoPrompt] = useState<string>('');
  const [tripoImage, setTripoImage] = useState<{ base64: string; type: string; preview: string; name: string } | null>(
    null
  );
  const [tripoTaskId, setTripoTaskId] = useState<string | null>(null);
  const [tripoStatus, setTripoStatus] = useState<string>('');
  const [tripoProgress, setTripoProgress] = useState<number>(0);
  const [tripoPreviewImg, setTripoPreviewImg] = useState<string | null>(null);
  const [tripoBusy, setTripoBusy] = useState<boolean>(false);
  const [tripoError, setTripoError] = useState<string | null>(null);
  const tripoFileRef = useRef<HTMLInputElement | null>(null);

  // CLI Runner & MCP Snippets
  const [cliTool, setCliTool] = useState<'claude' | 'codex' | 'opencode' | 'ollama'>('claude');
  const [cliPrompt, setCliPrompt] = useState<string>('');
  const [cliOutput, setCliOutput] = useState<string>('');
  const [cliActions, setCliActions] = useState<EngineAction[]>([]);
  const [cliRunning, setCliRunning] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/ai/status');
      if (r.ok) {
        const data = (await r.json()) as AiStatusResponse;
        setStatus(data);
      }
    } catch {
      // ignora erro transitório
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // Listener para callback do popup OAuth (OpenRouter / GitHub / Custom)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      const isTrusted =
        origin === window.location.origin || origin.endsWith('.run.app') || origin.includes('localhost');
      if (!isTrusted) return;
      const data = event.data as { type?: string; provider?: string; error?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthBusy(null);
        setOauthFeedback({
          ok: true,
          text: `Conta ${data.provider || 'OAuth'} conectada com sucesso! Modelos liberados.`,
        });
        onLog(`Login Web (${data.provider || 'OAuth'}) conectado com sucesso!`);
        void refreshStatus();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        setOauthBusy(null);
        setOauthFeedback({
          ok: false,
          text: data.error || 'Falha na autenticação via Web.',
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onLog, refreshStatus]);

  const buildSceneSummary = () => {
    const list = entities.slice(0, 30).map((e) => ({
      name: e.name,
      kind: e.kind,
      pos: e.position,
      bones: e.boneNames.length,
      clips: e.animator.clips.map((c) => c.name),
      mechanic: e.script.mechanicPreset,
      fx: e.effectPreset ?? 'None',
    }));
    return JSON.stringify({ projectName, mode, count: entities.length, entities: list });
  };

  const tryDirectLocalBrowserChat = async (cleanPrompt: string, modelName: string): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const contextMsg = `Estado atual da cena:\n${buildSceneSummary()}\n\nPedido do desenvolvedor:\n${cleanPrompt}`;
    try {
      if (localPreset === 'ollama') {
        const res = await fetch('http://127.0.0.1:11434/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: modelName,
            stream: false,
            messages: [
              { role: 'system', content: KODA_LOCAL_SYSTEM_PROMPT },
              { role: 'user', content: contextMsg },
            ],
          }),
        });
        if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
        const json = (await res.json()) as { message?: { content?: string } };
        return json.message?.content || '';
      }

      const res = await fetch('http://127.0.0.1:1234/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: modelName,
          messages: [
            { role: 'system', content: KODA_LOCAL_SYSTEM_PROMPT },
            { role: 'user', content: contextMsg },
          ],
        }),
      });
      if (!res.ok) throw new Error(`LM Studio HTTP ${res.status}`);
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return json.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(timer);
    }
  };

  const handleSendAssist = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = prompt.trim();
    if (!clean || assistLoading) return;
    setAssistLoading(true);
    setAssistError(null);

    try {
      if (provider === 'local') {
        const chosenModel = customModel.trim() || localModels[0] || status?.localModelDefault || 'llama3.2';
        try {
          const directReply = await tryDirectLocalBrowserChat(clean, chosenModel);
          if (directReply) {
            const actions = extractKodaActionsClient(directReply);
            setAssistReply(directReply.replace(/```koda-actions[\s\S]*?```/gi, '').trim() || directReply);
            setPendingActions(actions);
            if (autoApply && actions.length > 0) {
              onApplyActions(actions, `IA Local (${localPreset}:${chosenModel})`);
            }
            return;
          }
        } catch {
          // fallback para o servidor local/backend
        }
      }

      const res = await fetch('/api/v1/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: customModel.trim() || undefined,
          localPreset,
          prompt: clean,
          sceneSummary: buildSceneSummary(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        text?: string;
        actions?: EngineAction[];
        error?: string;
      };
      if (!res.ok) {
        setAssistError(data.error || `Erro HTTP ${res.status}`);
        return;
      }
      const reply = data.text || '';
      const actions = Array.isArray(data.actions) ? data.actions : [];
      setAssistReply(reply.replace(/```koda-actions[\s\S]*?```/gi, '').trim() || reply);
      setPendingActions(actions);
      if (autoApply && actions.length > 0) {
        onApplyActions(actions, `IA:${PROVIDER_MODELS[provider].label}`);
      }
    } catch (err) {
      setAssistError(err instanceof Error ? err.message : 'Falha de conexão com servidor.');
    } finally {
      setAssistLoading(false);
    }
  };

  const handleStartOAuth = async (oauthProvider: 'openrouter' | 'github' | 'custom') => {
    setOauthBusy(oauthProvider);
    setOauthFeedback(null);
    try {
      const res = await fetch(`/api/auth/oauth/url/${oauthProvider}`);
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setOauthFeedback({ ok: false, text: data.error || 'Não foi possível gerar link OAuth.' });
        setOauthBusy(null);
        return;
      }
      const popup = window.open(data.url, 'koda_oauth_popup', 'width=560,height=680');
      if (!popup) {
        setOauthFeedback({
          ok: false,
          text: 'O navegador bloqueou o popup de login. Permita popups para este site e clique novamente.',
        });
        setOauthBusy(null);
      }
    } catch (err) {
      setOauthFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao iniciar OAuth.',
      });
      setOauthBusy(null);
    }
  };

  const handleDisconnectOAuth = async (oauthProvider: 'openrouter' | 'github' | 'custom') => {
    try {
      await fetch('/api/auth/oauth/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ provider: oauthProvider }),
      });
      setOauthFeedback({ ok: true, text: `Sessão ${oauthProvider} desconectada.` });
      await refreshStatus();
    } catch {
      setOauthFeedback({ ok: false, text: 'Erro ao desconectar sessão.' });
    }
  };

  const handleTestProvider = async (target: TestableProvider) => {
    setTestingProvider(target);
    try {
      const res = await fetch('/api/v1/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: target }),
      });
      const data = (await res.json()) as { ok?: boolean; source?: string; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        setTestResults((prev) => ({
          ...prev,
          [target]: { ok: false, text: data.error || `HTTP ${res.status}` },
        }));
      } else {
        setTestResults((prev) => ({
          ...prev,
          [target]: { ok: true, source: data.source, text: data.message || 'Conectado!' },
        }));
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [target]: { ok: false, text: err instanceof Error ? err.message : 'Erro de rede' },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleDetectLocalModels = async () => {
    setLocalDetecting(true);
    setLocalDetectMsg(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      if (localPreset === 'ollama') {
        const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { models?: Array<{ name?: string }> };
        const names = (json.models || []).map((m) => m.name || '').filter(Boolean);
        setLocalModels(names);
        if (names.length > 0 && !customModel) {
          setCustomModel(names[0]);
        }
        setLocalDetectMsg(
          names.length > 0
            ? `${names.length} modelo(s) encontrado(s) no Ollama local.`
            : 'Ollama respondeu, mas nenhum modelo foi baixado ainda (rode: ollama pull llama3.2).'
        );
      } else {
        const res = await fetch('http://127.0.0.1:1234/v1/models', { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const names = (json.data || []).map((m) => m.id || '').filter(Boolean);
        setLocalModels(names);
        if (names.length > 0 && !customModel) {
          setCustomModel(names[0]);
        }
        setLocalDetectMsg(
          names.length > 0
            ? `${names.length} modelo(s) ativo(s) no LM Studio.`
            : 'LM Studio ativo, mas nenhum modelo carregado no servidor local.'
        );
      }
    } catch {
      setLocalModels([]);
      setLocalDetectMsg(
        localPreset === 'ollama'
          ? 'Não alcançou 127.0.0.1:11434. Inicie o Ollama com OLLAMA_ORIGINS="*" ollama serve.'
          : 'Não alcançou 127.0.0.1:1234. Ative Local Server + CORS no LM Studio.'
      );
    } finally {
      clearTimeout(timer);
      setLocalDetecting(false);
    }
  };

  // Tripo 3D Polling
  useEffect(() => {
    if (!tripoTaskId) return;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/v1/tripo/task/${encodeURIComponent(tripoTaskId)}`);
        const data = (await res.json()) as {
          status?: string;
          progress?: number;
          previewImageUrl?: string | null;
          hasModel?: boolean;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setTripoError(data.error || 'Erro ao consultar Tripo 3D');
          setTripoBusy(false);
          setTripoTaskId(null);
          return;
        }
        setTripoStatus(data.status || 'running');
        setTripoProgress(typeof data.progress === 'number' ? data.progress : 0);
        if (data.previewImageUrl) setTripoPreviewImg(data.previewImageUrl);

        if (data.status === 'success' && data.hasModel) {
          setTripoStatus('downloading');
          const glbRes = await fetch(`/api/v1/tripo/model/${encodeURIComponent(tripoTaskId)}`);
          if (!glbRes.ok) {
            const errJson = (await glbRes.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `Erro ao baixar GLB (${glbRes.status})`);
          }
          const buffer = await glbRes.arrayBuffer();
          const safeName =
            (tripoPrompt.trim().slice(0, 22).replace(/[^a-zA-Z0-9_-]+/g, '_') || `Tripo_${tripoTaskId.slice(0, 6)}`) +
            '.glb';
          await onImportTripoGlb(safeName, buffer);
          if (!active) return;
          setTripoStatus('imported');
          setTripoProgress(100);
          setTripoBusy(false);
          setTripoTaskId(null);
          onLog(`Modelo Tripo 3D '${safeName}' importado com PBR para a cena!`);
        } else if (data.status === 'failed' || data.status === 'cancelled') {
          setTripoError(`Tarefa Tripo 3D ${data.status}.`);
          setTripoBusy(false);
          setTripoTaskId(null);
        }
      } catch (err) {
        if (!active) return;
        setTripoError(err instanceof Error ? err.message : 'Erro no polling Tripo 3D');
        setTripoBusy(false);
        setTripoTaskId(null);
      }
    };

    const timer = setInterval(poll, 2500);
    poll();
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [tripoTaskId, tripoPrompt, onImportTripoGlb, onLog]);

  const handleStartTripo = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!tripoPrompt.trim() && !tripoImage) || tripoBusy) return;
    setTripoBusy(true);
    setTripoError(null);
    setTripoPreviewImg(null);
    setTripoProgress(5);
    setTripoStatus('queued');
    try {
      const res = await fetch('/api/v1/tripo/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: tripoPrompt.trim() || undefined,
          imageBase64: tripoImage?.base64,
          imageType: tripoImage?.type,
        }),
      });
      const data = (await res.json()) as { taskId?: string; error?: string };
      if (!res.ok || !data.taskId) {
        setTripoError(data.error || 'Falha ao iniciar geração Tripo 3D.');
        setTripoBusy(false);
        return;
      }
      setTripoTaskId(data.taskId);
    } catch (err) {
      setTripoError(err instanceof Error ? err.message : 'Erro de conexão Tripo 3D.');
      setTripoBusy(false);
    }
  };

  const handlePickTripoImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const [, b64] = reader.result.split(',');
        const ext = file.name.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
        setTripoImage({
          base64: b64 || '',
          type: ext,
          preview: reader.result,
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunCli = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliPrompt.trim() || cliRunning) return;
    setCliRunning(true);
    setCliOutput('');
    setCliActions([]);
    try {
      const res = await fetch('/api/v1/cli/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: cliTool,
          prompt: cliPrompt.trim(),
          model: cliTool === 'ollama' ? status?.localModelDefault || 'llama3.2' : undefined,
        }),
      });
      const data = (await res.json()) as {
        stdout?: string;
        stderr?: string;
        error?: string;
        actions?: EngineAction[];
      };
      if (!res.ok) {
        setCliOutput(data.error || 'Erro ao executar CLI.');
      } else {
        setCliOutput([data.stdout, data.stderr].filter(Boolean).join('\n').trim() || '(Sem saída)');
        setCliActions(Array.isArray(data.actions) ? data.actions : []);
      }
    } catch (err) {
      setCliOutput(err instanceof Error ? err.message : 'Falha ao chamar /api/v1/cli/run');
    } finally {
      setCliRunning(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const callbackDisplay = status?.oauth?.callbackUrl || `${origin}/auth/callback`;
  const snippets = [
    {
      id: 'claude-mcp',
      title: 'Claude Code (MCP)',
      code: `claude mcp add --transport http koda-engine ${origin}/api/mcp`,
    },
    {
      id: 'opencode-mcp',
      title: 'OpenCode (opencode.json)',
      code: `{ "mcp": { "koda-engine": { "type": "remote", "url": "${origin}/api/mcp" } } }`,
    },
    {
      id: 'codex-mcp',
      title: 'Codex CLI (~/.codex/config.toml)',
      code: `[mcp_servers.koda_engine]\nurl = "${origin}/api/mcp"`,
    },
    {
      id: 'rest-api',
      title: 'HTTP/REST API (curl)',
      code: `curl -X POST ${origin}/api/v1/scene/commands -H "Content-Type: application/json" -d '{"type":"spawn_entity","payload":{"kind":"Rig3D","name":"ChefeIA","position":{"x":0,"y":0,"z":2}}}'`,
    },
  ];

  const copyText = (id: string, txt: string) => {
    navigator.clipboard?.writeText(txt);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const providerConfigured = (p: AiProvider) => {
    if (p === 'local') return localModels.length > 0 || Boolean(status?.providers.localConfigured);
    if (!status) return false;
    return status.providers[p];
  };

  const envRows: Array<{ id: TestableProvider; label: string; envName: string }> = [
    { id: 'gemini', label: 'Gemini', envName: 'GEMINI_API_KEY' },
    { id: 'claude', label: 'Claude', envName: 'ANTHROPIC_API_KEY' },
    { id: 'codex', label: 'Codex / OpenAI', envName: 'OPENAI_API_KEY' },
    { id: 'opencode', label: 'OpenCode', envName: 'OPENCODE_API_KEY' },
    { id: 'tripo3d', label: 'Tripo 3D', envName: 'TRIPO_API_KEY' },
  ];

  return (
    <div className="flex flex-col h-full gap-2 text-xs">
      <input
        ref={tripoFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePickTripoImage(f);
          e.target.value = '';
        }}
      />

      {/* Navegação interna do Hub IA / Contas / Tripo / MCP */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSubTab('assist')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium ${
              subTab === 'assist' ? 'bg-blue-600 text-white' : 'bg-[#0B0D11] text-slate-300 hover:text-white'
            }`}
          >
            <Bot className="w-3.5 h-3.5" /> Assistente IA
          </button>
          <button
            type="button"
            onClick={() => setSubTab('accounts')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium ${
              subTab === 'accounts' ? 'bg-amber-600 text-white' : 'bg-[#0B0D11] text-slate-300 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" /> Contas &amp; Conexões (OAuth / .env / Local)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tripo')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium ${
              subTab === 'tripo' ? 'bg-purple-600 text-white' : 'bg-[#0B0D11] text-slate-300 hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5" /> Tripo 3D IA
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mcp')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium ${
              subTab === 'mcp' ? 'bg-emerald-600 text-white' : 'bg-[#0B0D11] text-slate-300 hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" /> MCP + HTTP/REST + CLI
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          {status?.oauth?.openrouter && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px]">
              Web OAuth Ativo
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Wifi className={`w-3 h-3 ${bridgeConnected ? 'text-emerald-400' : 'text-slate-500'}`} />
            {bridgeConnected ? 'Sync Live Ativo' : 'Offline'}
          </span>
        </div>
      </div>

      {/* ABA 1: ASSISTENTE IA UNIFICADO */}
      {subTab === 'assist' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-2.5">
          <div className="flex flex-col gap-1.5 min-h-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(PROVIDER_MODELS) as AiProvider[]).map((key) => {
                const ok = providerConfigured(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setProvider(key);
                      setCustomModel('');
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                      provider === key
                        ? 'bg-blue-600/25 border-blue-400 text-white'
                        : 'bg-[#0B0D11] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                    {PROVIDER_MODELS[key].label}
                  </button>
                );
              })}

              {provider === 'local' && (
                <select
                  value={localPreset}
                  onChange={(e) => setLocalPreset(e.target.value as 'ollama' | 'lmstudio')}
                  className="bg-[#0B0D11] border border-white/10 rounded px-1.5 py-1 text-[11px] text-slate-200"
                >
                  <option value="ollama">Ollama (11434)</option>
                  <option value="lmstudio">LM Studio (1234)</option>
                </select>
              )}

              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder={`Modelo (${PROVIDER_MODELS[provider].defaultModel})`}
                className="w-40 bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-[11px] font-mono text-slate-200"
              />

              <button
                type="button"
                onClick={() => setSubTab('accounts')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/35 text-amber-200 text-[10px] font-medium"
              >
                <KeyRound className="w-3 h-3" /> Login / Testar
              </button>

              <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 ml-auto">
                <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} />
                Auto-aplicar na cena
              </label>
            </div>

            <div className="flex flex-wrap gap-1">
              {[
                {
                  label: '+ Chefe Zumbi 3D',
                  text: 'Crie um Rig3D chamado ChefeZumbi na posição (2, 0, -2) com mecânica ZombieEnemy e material PBR com efeito PulseAura roxo.',
                },
                {
                  label: '+ Pose Guarda Lutador',
                  text: 'Ajuste os ossos de Lutador_3D para uma pose de guarda de boxe (cotovelos dobrados forearmL e forearmR em -95) e salve a pose.',
                },
                {
                  label: '+ Animação Soco Play',
                  text: 'Crie uma animação chamada SuperSoco com keyframes no armR e forearmR que rode automaticamente no Play Mode.',
                },
                {
                  label: '+ Script C# Patrulha',
                  text: 'Gere um script C# chamado PatrulhaInteligente com movimento suave em X e Z.',
                },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => setPrompt(chip.text)}
                  className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-[10px] text-slate-300"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSendAssist} className="flex gap-1.5 mt-auto">
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={`Peça para ${PROVIDER_MODELS[provider].label} criar objetos, ossos, animações, shaders ou scripts...`}
                className="flex-1 bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={assistLoading}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium"
              >
                {assistLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Enviar
              </button>
            </form>
          </div>

          <div className="flex flex-col bg-[#0B0D11] border border-white/10 rounded p-2 min-h-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 pb-1 mb-1 border-b border-white/[0.06] shrink-0">
              <span className="font-mono text-[11px] text-slate-400">
                Resposta ({PROVIDER_MODELS[provider].label})
                {!providerConfigured(provider) && (
                  <button
                    type="button"
                    onClick={() => setSubTab('accounts')}
                    className="text-amber-400 hover:text-amber-300 underline ml-2"
                  >
                    Conectar conta ou configurar .env
                  </button>
                )}
              </span>
              {pendingActions.length > 0 && (
                <button
                  type="button"
                  onClick={() => onApplyActions(pendingActions, `IA:${PROVIDER_MODELS[provider].label}`)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium"
                >
                  <Play className="w-3 h-3" /> Aplicar {pendingActions.length} ação(ões)
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto text-[11px] text-slate-200 whitespace-pre-wrap leading-relaxed">
              {assistError ? (
                <div className="space-y-1.5">
                  <span className="text-red-400 block">{assistError}</span>
                  <button
                    type="button"
                    onClick={() => setSubTab('accounts')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-medium"
                  >
                    <KeyRound className="w-3 h-3" /> Abrir Contas &amp; Conexões
                  </button>
                </div>
              ) : assistReply ? (
                assistReply
              ) : (
                <span className="text-slate-500">
                  Escolha sua IA predileta (Gemini, Claude, Codex, OpenCode ou IA Local via Ollama/LM Studio) para
                  construir mecânicas, animações de ossos, materiais PBR e scripts direto na cena.
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: CONTAS & CONEXÕES (OAUTH WEB + .ENV TESTE AO VIVO + IA LOCAL NO PC) */}
      {subTab === 'accounts' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-2.5 overflow-y-auto pr-1">
          {/* Card 1: Login Web (OAuth Popup) */}
          <div className="bg-[#0B0D11] border border-white/10 rounded p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white flex items-center gap-1.5">
                <ExternalLink className="w-3.5 h-3.5 text-blue-400" /> Login Web (OAuth Popup)
              </span>
              <button
                type="button"
                onClick={() => void refreshStatus()}
                title="Atualizar status"
                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              Autentique direto pelo navegador sem colar chaves no editor. 1 login OpenRouter já libera Claude, Codex,
              OpenCode e Gemini.
            </p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1.5 bg-[#121620] border border-white/10 rounded p-1.5">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-200">OpenRouter (OAuth PKCE)</div>
                  <div className="text-[10px] text-slate-400">
                    {status?.oauth?.openrouter ? 'Conectado via sessão web segura' : 'Sem Client ID necessário'}
                  </div>
                </div>
                {status?.oauth?.openrouter ? (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectOAuth('openrouter')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/20 hover:bg-red-600/35 text-red-300 text-[10px] shrink-0"
                  >
                    <LogOut className="w-3 h-3" /> Sair
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={oauthBusy !== null}
                    onClick={() => void handleStartOAuth('openrouter')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[10px] font-medium shrink-0"
                  >
                    {oauthBusy === 'openrouter' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Entrar Web'}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-1.5 bg-[#121620] border border-white/10 rounded p-1.5">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-200">GitHub Models (OAuth)</div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {status?.oauth?.github
                      ? `Conectado (@${status.oauth.githubLogin || 'GitHub'})`
                      : status?.oauth?.githubConfigured
                        ? 'App OAuth pronto'
                        : 'Defina GITHUB_CLIENT_ID / SECRET'}
                  </div>
                </div>
                {status?.oauth?.github ? (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectOAuth('github')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/20 hover:bg-red-600/35 text-red-300 text-[10px] shrink-0"
                  >
                    <LogOut className="w-3 h-3" /> Sair
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={oauthBusy !== null || !status?.oauth?.githubConfigured}
                    onClick={() => void handleStartOAuth('github')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-45 text-white text-[10px] font-medium shrink-0"
                  >
                    {oauthBusy === 'github' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Conectar'}
                  </button>
                )}
              </div>

              {status?.oauth?.customConfigured && (
                <div className="flex items-center justify-between gap-1.5 bg-[#121620] border border-white/10 rounded p-1.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-200">Provedor OAuth Custom</div>
                    <div className="text-[10px] text-slate-400">
                      {status.oauth.custom ? 'Sessão OAuth ativa' : 'Configurado via .env'}
                    </div>
                  </div>
                  {status.oauth.custom ? (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectOAuth('custom')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600/20 text-red-300 text-[10px]"
                    >
                      <LogOut className="w-3 h-3" /> Sair
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={oauthBusy !== null}
                      onClick={() => void handleStartOAuth('custom')}
                      className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-medium"
                    >
                      Conectar
                    </button>
                  )}
                </div>
              )}
            </div>

            {oauthFeedback && (
              <div
                className={`text-[10px] p-1.5 rounded border ${
                  oauthFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-300'
                }`}
              >
                {oauthFeedback.text}
              </div>
            )}

            <div className="mt-auto pt-1 border-t border-white/[0.06] space-y-1">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>Callback URL OAuth:</span>
                <button
                  type="button"
                  onClick={() => copyText('oauth-cb', callbackDisplay)}
                  className="inline-flex items-center gap-1 text-blue-300 hover:text-blue-200"
                >
                  {copiedKey === 'oauth-cb' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedKey === 'oauth-cb' ? 'Copiada' : 'Copiar'}
                </button>
              </div>
              <div className="font-mono text-[9.5px] text-slate-300 bg-[#121620] border border-white/10 rounded px-1.5 py-1 break-all">
                {callbackDisplay}
              </div>
            </div>
          </div>

          {/* Card 2: Chaves no .env / Segredos + Teste Ao Vivo */}
          <div className="bg-[#0B0D11] border border-white/10 rounded p-2.5 flex flex-col gap-2">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-amber-400" /> Chaves no .env / Segredos + Teste Ao Vivo
            </span>
            <p className="text-[11px] text-slate-400 leading-snug">
              Por segurança, chaves de API ficam somente no servidor (<span className="font-mono">.env</span> / Segredos
              do projeto) e nunca no navegador.
            </p>

            <div className="space-y-1.5">
              {envRows.map((row) => {
                const hasEnv = Boolean(status?.envKeys?.[row.id]);
                const hasOAuth = row.id !== 'tripo3d' && Boolean(status?.oauth?.openrouter || status?.oauth?.github);
                const result = testResults[row.id];
                return (
                  <div key={row.id} className="bg-[#121620] border border-white/10 rounded p-1.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-slate-200">{row.label}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {hasEnv ? `${row.envName} ativa` : hasOAuth ? 'Via Login Web' : `Defina ${row.envName}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={testingProvider === row.id}
                        onClick={() => void handleTestProvider(row.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-50 text-slate-100 text-[10px] shrink-0"
                      >
                        {testingProvider === row.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Testar'}
                      </button>
                    </div>
                    {result && (
                      <div
                        className={`flex items-start gap-1 text-[10px] ${
                          result.ok ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {result.ok ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3 h-3 shrink-0 mt-0.5" />
                        )}
                        <span className="break-words">
                          {result.source ? `${result.source}: ` : ''}
                          {result.text}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 3: IA Local no PC (Ollama / LM Studio direto do navegador) */}
          <div className="bg-[#0B0D11] border border-white/10 rounded p-2.5 flex flex-col gap-2">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-emerald-400" /> IA Local no PC (Ollama / LM Studio)
            </span>
            <p className="text-[11px] text-slate-400 leading-snug">
              Conecta direto do seu navegador ao motor local rodando no seu Windows/Mac/Linux, sem precisar de chave na
              nuvem.
            </p>

            <div className="flex gap-1.5">
              <select
                value={localPreset}
                onChange={(e) => setLocalPreset(e.target.value as 'ollama' | 'lmstudio')}
                className="flex-1 bg-[#121620] border border-white/10 rounded px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="ollama">Ollama (127.0.0.1:11434)</option>
                <option value="lmstudio">LM Studio (127.0.0.1:1234)</option>
              </select>
              <button
                type="button"
                disabled={localDetecting}
                onClick={() => void handleDetectLocalModels()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-medium shrink-0"
              >
                {localDetecting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                Detectar no PC
              </button>
            </div>

            {localDetectMsg && (
              <div
                className={`text-[10px] p-1.5 rounded border ${
                  localModels.length > 0
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                }`}
              >
                {localDetectMsg}
              </div>
            )}

            {localModels.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] text-slate-400">Modelos detectados (clique para ativar):</div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {localModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setProvider('local');
                        setCustomModel(m);
                        setSubTab('assist');
                      }}
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] ${
                        customModel === m
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-[#121620] border-white/10 text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-auto bg-[#121620] border border-white/10 rounded p-2 text-[10px] text-slate-400 space-y-1">
              <div className="text-slate-300 font-medium">Dica rápida para acesso no navegador:</div>
              <div className="font-mono text-[9.5px] text-emerald-300 select-all">OLLAMA_ORIGINS=* ollama serve</div>
              <div>Ou no LM Studio habilite &quot;Enable CORS&quot; na aba Developer / Local Server.</div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 3: TRIPO 3D */}
      {subTab === 'tripo' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-3">
          <form onSubmit={handleStartTripo} className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">
                Gerar Modelo 3D PBR (.GLB com texturas reais) via Tripo 3D
              </span>
              <span className={status?.providers.tripo3d ? 'text-emerald-400 font-mono' : 'text-amber-400 font-mono'}>
                {status?.providers.tripo3d ? 'TRIPO_API_KEY ativa' : 'Defina TRIPO_API_KEY no .env'}
              </span>
            </div>

            <input
              value={tripoPrompt}
              onChange={(e) => setTripoPrompt(e.target.value)}
              placeholder="Descreva o objeto ou personagem 3D (ex: futuristic cyberpunk mech warrior low poly game ready)"
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-slate-200"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => tripoFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0B0D11] border border-white/15 hover:border-purple-400 text-slate-200"
              >
                <Upload className="w-3.5 h-3.5" />
                {tripoImage ? `Imagem: ${tripoImage.name}` : 'Opcional: Imagem → 3D'}
              </button>
              {tripoImage && (
                <button
                  type="button"
                  onClick={() => setTripoImage(null)}
                  className="text-[11px] text-slate-400 hover:text-red-300"
                >
                  Remover imagem
                </button>
              )}

              <button
                type="submit"
                disabled={tripoBusy}
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-medium"
              >
                {tripoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                {tripoBusy ? 'Gerando 3D...' : 'Gerar & Importar GLB'}
              </button>
            </div>

            {tripoError && <div className="text-[11px] text-red-400 font-mono">{tripoError}</div>}
          </form>

          <div className="flex items-center gap-3 bg-[#0B0D11] border border-white/10 rounded p-2.5 min-h-0">
            <div className="w-24 h-24 rounded bg-[#151924] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
              {tripoPreviewImg ? (
                <img src={tripoPreviewImg} alt="Preview Tripo 3D" className="w-full h-full object-contain" />
              ) : tripoImage ? (
                <img src={tripoImage.preview} alt="Referência" className="w-full h-full object-contain" />
              ) : (
                <Sparkles className="w-6 h-6 text-purple-400/70" />
              )}
            </div>
            <div className="flex-1 space-y-1.5 min-w-0">
              <div className="font-medium text-slate-200">
                Status:{' '}
                <span className="font-mono text-purple-300">
                  {tripoStatus || 'Aguardando prompt ou imagem'}
                </span>
              </div>
              <div className="w-full h-2 rounded bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-purple-500 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, tripoProgress))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Ao concluir, o arquivo .GLB PBR com texturas é baixado automaticamente e adicionado na cena 3D e na pasta
                Assets.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: MCP + HTTP/REST + CLI */}
      {subTab === 'mcp' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-2.5 overflow-hidden">
          <div className="flex flex-col gap-1.5 overflow-y-auto pr-1">
            {snippets.map((s) => (
              <div key={s.id} className="bg-[#0B0D11] border border-white/10 rounded p-1.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[11px] text-emerald-300">{s.title}</span>
                  <button
                    type="button"
                    onClick={() => copyText(s.id, s.code)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-slate-300"
                  >
                    {copiedKey === s.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === s.id ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
                <pre className="font-mono text-[10px] text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                  {s.code}
                </pre>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-1.5 min-h-0 bg-[#0B0D11] border border-white/10 rounded p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[11px] text-slate-200">Executar CLI Local (Bridge Seguro)</span>
              <div className="flex items-center gap-1 font-mono text-[10px]">
                {(['claude', 'codex', 'opencode', 'ollama'] as const).map((bin) => (
                  <button
                    key={bin}
                    type="button"
                    onClick={() => setCliTool(bin)}
                    className={`px-1.5 py-0.5 rounded border ${
                      cliTool === bin
                        ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                        : 'bg-[#121620] border-white/10 text-slate-400'
                    }`}
                  >
                    {bin} {status?.cliAvailable[bin] ? '✓' : '·'}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleRunCli} className="flex gap-1.5">
              <input
                value={cliPrompt}
                onChange={(e) => setCliPrompt(e.target.value)}
                placeholder={`Enviar comando para ${cliTool} CLI...`}
                className="flex-1 bg-[#121620] border border-white/10 rounded px-2 py-1 font-mono text-[11px] text-slate-200"
              />
              <button
                type="submit"
                disabled={cliRunning}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px]"
              >
                {cliRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                Rodar
              </button>
            </form>

            {cliActions.length > 0 && (
              <button
                type="button"
                onClick={() => onApplyActions(cliActions, `CLI:${cliTool}`)}
                className="self-start px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px]"
              >
                Aplicar {cliActions.length} ação(ões) da CLI na cena
              </button>
            )}

            <pre className="flex-1 overflow-y-auto font-mono text-[10px] text-slate-300 whitespace-pre-wrap">
              {cliOutput || 'Endpoints ativos: MCP POST /api/mcp | REST GET /api/v1/scene | POST /api/v1/scene/commands'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
