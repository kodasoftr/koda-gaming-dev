import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

type OAuthProviderId = 'openrouter' | 'github' | 'custom';

interface OAuthSessionData {
  openrouterToken?: string;
  openrouterLabel?: string;
  githubToken?: string;
  githubLogin?: string;
  customToken?: string;
  customLabel?: string;
  updatedAt: number;
}

interface PendingOAuthState {
  sid: string;
  provider: OAuthProviderId;
  codeVerifier?: string;
  redirectUri: string;
  createdAt: number;
}

const oauthSessions = new Map<string, OAuthSessionData>();
const pendingOAuthByState = new Map<string, PendingOAuthState>();
const pendingOpenRouterBySid = new Map<string, PendingOAuthState>();

function parseCookies(req: Request): Record<string, string> {
  const header = String(req.headers.cookie || '');
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function getOrCreateSessionId(req: Request, res: Response): string {
  const cookies = parseCookies(req);
  let sid = cookies['koda_oauth_sid'];
  if (!sid || !/^[a-f0-9]{32,64}$/i.test(sid)) {
    sid = crypto.randomBytes(24).toString('hex');
  }
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const flags = isHttps
    ? 'Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=86400'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=86400';
  res.setHeader('Set-Cookie', `koda_oauth_sid=${sid}; ${flags}`);
  return sid;
}

function getSessionData(req: Request): OAuthSessionData | undefined {
  const cookies = parseCookies(req);
  const sid = cookies['koda_oauth_sid'];
  if (!sid) return undefined;
  return oauthSessions.get(sid);
}

function getCallbackUrl(req: Request): string {
  const envUrl = getSafeEnv('APP_URL');
  if (envUrl) {
    return `${envUrl.replace(/\/$/, '')}/auth/callback`;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}/auth/callback`;
}

function verifySameOriginOrHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = String(req.headers.origin || '');
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '');
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}


type KodaCommandType =
  | 'spawn_entity'
  | 'update_entity'
  | 'delete_entity'
  | 'set_bone_pose'
  | 'create_animation'
  | 'create_script'
  | 'set_material_fx'
  | 'import_tripo_model';

interface SceneCommand {
  id: number;
  type: KodaCommandType;
  payload: Record<string, unknown>;
  source: string;
  createdAt: string;
}

interface SceneSnapshot {
  projectId: string;
  projectName: string;
  mode: '3D' | '2D';
  entities: unknown[];
  scripts: unknown[];
  transitions: unknown[];
  updatedAt: string;
}

let latestSnapshot: SceneSnapshot = {
  projectId: 'none',
  projectName: 'Koda Workspace',
  mode: '3D',
  entities: [],
  scripts: [],
  transitions: [],
  updatedAt: new Date().toISOString(),
};

let commandSeq = 1;
const commandQueue: SceneCommand[] = [];
const sseClients = new Set<Response>();

const ALLOWED_COMMAND_TYPES = new Set<KodaCommandType>([
  'spawn_entity',
  'update_entity',
  'delete_entity',
  'set_bone_pose',
  'create_animation',
  'create_script',
  'set_material_fx',
  'import_tripo_model',
]);

function enqueueCommand(type: KodaCommandType, payload: Record<string, unknown>, source: string): SceneCommand {
  const cmd: SceneCommand = {
    id: commandSeq++,
    type,
    payload,
    source,
    createdAt: new Date().toISOString(),
  };
  commandQueue.push(cmd);
  if (commandQueue.length > 200) {
    commandQueue.splice(0, commandQueue.length - 200);
  }
  const serialized = `event: command\ndata: ${JSON.stringify(cmd)}\n\n`;
  sseClients.forEach((res) => {
    try {
      res.write(serialized);
    } catch {
      sseClients.delete(res);
    }
  });
  return cmd;
}

function getSafeEnv(name: string): string {
  const v = (process.env[name] || '').trim();
  if (!v || v.startsWith('MY_')) return '';
  return v;
}

function isAllowedLocalBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1';
  } catch {
    return false;
  }
}

async function checkCliBinary(bin: string): Promise<boolean> {
  const allowed = ['claude', 'codex', 'opencode', 'ollama'];
  if (!allowed.includes(bin)) return false;
  try {
    await execFileAsync('which', [bin], { timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

function authExternalMiddleware(req: Request, res: Response, next: NextFunction): void {
  const token = getSafeEnv('KODA_API_TOKEN');
  if (!token) {
    next();
    return;
  }
  const authHeader = String(req.headers.authorization || '');
  if (authHeader === `Bearer ${token}`) {
    next();
    return;
  }
  res.status(401).json({ error: 'Token Bearer inválido ou ausente para API externa.' });
}

const KODA_SYSTEM_PROMPT = `Você é o arquiteto especialista da Koda Game Dev Engine (C++20 / DirectX 11 / WebGPU / Three.js / Unity-Godot compatible).
Ajude o desenvolvedor em português claro e direto a criar jogos 2D/3D, scripts (C#, Kotlin JNI ou C++), materiais PBR, efeitos 3D, poses de ossos e animações estilo Blender.

Se o usuário pedir para criar, alterar, animar ou programar algo na cena, inclua AO FINAL da sua resposta exatamente um bloco JSON dentro de \`\`\`koda-actions ... \`\`\` com um array de ações válidas entre:
- { "type": "spawn_entity", "payload": { "kind": "Rig3D" | "Mesh3D" | "Sprite2D" | "Camera" | "PointLight", "primitive": "Cube" | "Sphere" | "Plane" | "Cylinder" | "Cone", "name": "Nome", "position": {"x":0,"y":0,"z":0}, "scale": {"x":1,"y":1,"z":1}, "color": "#3B82F6", "mechanicPreset": "None" | "Brawler3D" | "ZombieEnemy" | "SpiderEnemy" | "CollectibleSpin" | "Patrol", "visualArchetype": "default" | "spider" | "spinning_can" | "drone" | "house" | "spawner_crate" } }
- { "type": "update_entity", "payload": { "targetName": "Nome", "position": {"x":0,"y":0,"z":0}, "rotation": {"x":0,"y":0,"z":0}, "scale": {"x":1,"y":1,"z":1}, "color": "#FFFFFF", "playClipOnStart": true } }
- { "type": "set_bone_pose", "payload": { "targetName": "Nome", "bones": { "hips": {"position":{"x":0,"y":0.92,"z":0},"rotation":{"x":0,"y":0,"z":0}}, "spine": {"rotation":{"x":15,"y":0,"z":0}}, "armL": {"rotation":{"x":-75,"y":0,"z":20}}, "forearmL": {"rotation":{"x":-80,"y":0,"z":0}}, "armR": {"rotation":{"x":-75,"y":0,"z":-20}}, "forearmR": {"rotation":{"x":-80,"y":0,"z":0}}, "legL": {"rotation":{"x":0,"y":0,"z":0}}, "shinL": {"rotation":{"x":0,"y":0,"z":0}}, "legR": {"rotation":{"x":0,"y":0,"z":0}}, "shinR": {"rotation":{"x":0,"y":0,"z":0}}, "head": {"rotation":{"x":0,"y":0,"z":0}} } } }
- { "type": "create_animation", "payload": { "targetName": "Nome", "clipName": "Golpe_Especial", "duration": 1.2, "loop": true, "playClipOnStart": true, "keyframes": [ { "time": 0, "targetName": "armR", "property": "rotation", "axis": "x", "value": -20 }, { "time": 0.5, "targetName": "armR", "property": "rotation", "axis": "x", "value": -120 } ] } }
- { "type": "set_material_fx", "payload": { "targetName": "Nome", "metallic": 0.8, "roughness": 0.25, "emissiveColor": "#38BDF8", "emissiveIntensity": 1.4, "effectPreset": "None" | "EmissiveGlow" | "RimHolo" | "PulseAura" | "TrailSparks" | "OutlineToon", "opacity": 1.0 } }
- { "type": "create_script", "payload": { "name": "MeuController", "language": "CSharp_Mono" | "Kotlin_JNI" | "Native_CPP", "attachTo": "NomeOpcional", "code": "// código completo" } }`;

function extractKodaActions(text: string): Array<{ type: KodaCommandType; payload: Record<string, unknown> }> {
  const match = text.match(/```koda-actions\s*([\s\S]*?)```/i);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1].trim());
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is { type: KodaCommandType; payload: Record<string, unknown> } =>
        Boolean(item && typeof item === 'object' && ALLOWED_COMMAND_TYPES.has(item.type) && item.payload && typeof item.payload === 'object')
    );
  } catch {
    return [];
  }
}

const MCP_TOOLS = [
  {
    name: 'koda_get_scene',
    description: 'Retorna o snapshot atual da cena aberta no editor Koda Game Dev (entidades, ossos, scripts e modo 2D/3D).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'koda_spawn_entity',
    description: 'Cria uma nova entidade 3D/2D/Rig3D/Camera/Luz na cena aberta do Koda Game Dev.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        kind: { type: 'string', enum: ['Mesh3D', 'Rig3D', 'Rig2D', 'Sprite2D', 'PointLight', 'Camera'] },
        primitive: { type: 'string', enum: ['Cube', 'Sphere', 'Plane', 'Cylinder', 'Cone', 'Quad2D'] },
        visualArchetype: { type: 'string', enum: ['default', 'spider', 'spinning_can', 'drone', 'house', 'spawner_crate'] },
        position: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } },
        scale: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } },
        color: { type: 'string' },
        mechanicPreset: { type: 'string' },
      },
    },
  },
  {
    name: 'koda_update_entity',
    description: 'Atualiza posição, rotação, escala, cor ou comportamento em Play de uma entidade pelo nome.',
    inputSchema: {
      type: 'object',
      required: ['targetName'],
      properties: {
        targetName: { type: 'string' },
        position: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } },
        rotation: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } },
        scale: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } },
        color: { type: 'string' },
        playClipOnStart: { type: 'boolean' },
      },
    },
  },
  {
    name: 'koda_set_bone_pose',
    description: 'Define posição e rotação de ossos estilo Blender (hips, spine, head, armL, forearmL, armR, forearmR, legL, shinL, legR, shinR) e salva a pose.',
    inputSchema: {
      type: 'object',
      required: ['targetName', 'bones'],
      properties: {
        targetName: { type: 'string' },
        poseName: { type: 'string' },
        bones: { type: 'object' },
      },
    },
  },
  {
    name: 'koda_create_animation',
    description: 'Cria um clipe de animação com keyframes de ossos (posição/rotação/escala) pronto para rodar no Play Mode.',
    inputSchema: {
      type: 'object',
      required: ['targetName', 'clipName', 'keyframes'],
      properties: {
        targetName: { type: 'string' },
        clipName: { type: 'string' },
        duration: { type: 'number' },
        loop: { type: 'boolean' },
        playClipOnStart: { type: 'boolean' },
        keyframes: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'koda_set_material_fx',
    description: 'Configura material PBR (metallic, roughness, emissive) e efeito 3D (EmissiveGlow, RimHolo, PulseAura, TrailSparks, OutlineToon).',
    inputSchema: {
      type: 'object',
      required: ['targetName'],
      properties: {
        targetName: { type: 'string' },
        metallic: { type: 'number' },
        roughness: { type: 'number' },
        emissiveColor: { type: 'string' },
        emissiveIntensity: { type: 'number' },
        opacity: { type: 'number' },
        effectPreset: { type: 'string', enum: ['None', 'EmissiveGlow', 'RimHolo', 'PulseAura', 'TrailSparks', 'OutlineToon'] },
      },
    },
  },
  {
    name: 'koda_create_script',
    description: 'Cria um script C#, Kotlin JNI ou C++20 e opcionalmente vincula a uma entidade.',
    inputSchema: {
      type: 'object',
      required: ['name', 'code'],
      properties: {
        name: { type: 'string' },
        language: { type: 'string', enum: ['CSharp_Mono', 'Kotlin_JNI', 'Native_CPP'] },
        attachTo: { type: 'string' },
        code: { type: 'string' },
      },
    },
  },
  {
    name: 'koda_generate_tripo_3d',
    description: 'Inicia geração de modelo 3D com texturas PBR via Tripo 3D API a partir de um prompt de texto.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { type: 'string' },
      },
    },
  },
];

async function createTripoTask(prompt: string, imageBase64?: string, imageType?: string): Promise<{ taskId: string }> {
  const apiKey = getSafeEnv('TRIPO_API_KEY');
  if (!apiKey) {
    throw new Error('TRIPO_API_KEY não configurada nas variáveis de ambiente do servidor.');
  }

  let bodyPayload: Record<string, unknown>;
  if (imageBase64) {
    const cleanB64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    const ext = imageType === 'image/jpeg' ? 'jpg' : imageType === 'image/webp' ? 'webp' : 'png';
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: imageType || 'image/png' }), `reference.${ext}`);

    const upRes = await fetch('https://api.tripo3d.ai/v2/openapi/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    const upJson = (await upRes.json()) as { code?: number; message?: string; data?: { image_token?: string } };
    if (!upRes.ok || !upJson.data?.image_token) {
      throw new Error(upJson.message || `Falha no upload para Tripo 3D (${upRes.status})`);
    }
    bodyPayload = {
      type: 'image_to_model',
      file: { type: ext, file_token: upJson.data.image_token },
      model_version: 'v2.5-20250123',
      pbr: true,
      texture: true,
    };
  } else {
    bodyPayload = {
      type: 'text_to_model',
      prompt: prompt.slice(0, 1000),
      model_version: 'v2.5-20250123',
      pbr: true,
      texture: true,
    };
  }

  const res = await fetch('https://api.tripo3d.ai/v2/openapi/task', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(bodyPayload),
  });
  const json = (await res.json()) as { code?: number; message?: string; data?: { task_id?: string } };
  if (!res.ok || !json.data?.task_id) {
    throw new Error(json.message || `Tripo 3D retornou erro (${res.status})`);
  }
  return { taskId: json.data.task_id };
}

async function main() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'Koda Game Dev Full-Stack Bridge',
      version: '2.0.0',
      uptimeSec: Math.round(process.uptime()),
      pendingCommands: commandQueue.length,
      entitiesInScene: latestSnapshot.entities.length,
    });
  });

  app.get('/api/v1/engine/capabilities', async (_req, res) => {
    res.json({
      formats3D: ['glb', 'gltf', 'fbx', 'obj', 'mtl', 'dae', 'stl', 'ply', '3ds', 'usdz'],
      pbrMaps: ['albedo', 'normal', 'roughness', 'metallic', 'emissive', 'ao'],
      effects3D: ['None', 'EmissiveGlow', 'RimHolo', 'PulseAura', 'TrailSparks', 'OutlineToon'],
      rigBones: ['hips', 'spine', 'head', 'armL', 'forearmL', 'armR', 'forearmR', 'legL', 'shinL', 'legR', 'shinR'],
      protocols: {
        rest: '/api/v1/*',
        mcp: '/api/mcp',
        sse: '/api/v1/scene/events',
      },
      aiProviders: ['claude', 'codex', 'opencode', 'local', 'gemini', 'tripo3d'],
    });
  });

  // Live Scene Snapshot & Command Sync Bridge
  app.get('/api/v1/scene', authExternalMiddleware, (_req, res) => {
    res.json(latestSnapshot);
  });

  app.post('/api/v1/scene/snapshot', (req, res) => {
    const body = req.body as Partial<SceneSnapshot>;
    if (!body || !Array.isArray(body.entities)) {
      res.status(400).json({ error: 'Snapshot inválido.' });
      return;
    }
    latestSnapshot = {
      projectId: String(body.projectId || 'unknown'),
      projectName: String(body.projectName || 'Koda Project'),
      mode: body.mode === '2D' ? '2D' : '3D',
      entities: body.entities,
      scripts: Array.isArray(body.scripts) ? body.scripts : [],
      transitions: Array.isArray(body.transitions) ? body.transitions : [],
      updatedAt: new Date().toISOString(),
    };
    res.json({ ok: true, entitiesCount: latestSnapshot.entities.length });
  });

  app.get('/api/v1/scene/commands', (req, res) => {
    const after = Number(req.query.after || 0);
    const items = commandQueue.filter((c) => c.id > after);
    res.json({ latestId: commandSeq - 1, commands: items });
  });

  app.post('/api/v1/scene/commands', authExternalMiddleware, (req, res) => {
    const { type, payload, source } = req.body as {
      type?: KodaCommandType;
      payload?: Record<string, unknown>;
      source?: string;
    };
    if (!type || !ALLOWED_COMMAND_TYPES.has(type) || !payload || typeof payload !== 'object') {
      res.status(400).json({ error: 'Comando ou payload inválido.' });
      return;
    }
    const cmd = enqueueCommand(type, payload, String(source || 'http-rest'));
    res.status(201).json({ ok: true, command: cmd });
  });

  app.get('/api/v1/scene/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(`event: ready\ndata: ${JSON.stringify({ latestId: commandSeq - 1 })}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // Model Context Protocol (MCP) JSON-RPC 2.0 Server
  app.get('/api/mcp', (_req, res) => {
    res.json({
      name: 'koda-game-dev-mcp',
      version: '2.0.0',
      protocol: 'MCP JSON-RPC 2.0 over HTTP',
      endpoint: '/api/mcp',
      tools: MCP_TOOLS.map((t) => t.name),
    });
  });

  app.post('/api/mcp', authExternalMiddleware, async (req, res) => {
    const rpc = req.body as {
      jsonrpc?: string;
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    };
    const id = rpc?.id ?? null;
    const method = String(rpc?.method || '');
    const params = rpc?.params ?? {};

    const sendResult = (result: unknown) => {
      res.json({ jsonrpc: '2.0', id, result });
    };
    const sendError = (code: number, message: string) => {
      res.status(200).json({ jsonrpc: '2.0', id, error: { code, message } });
    };

    try {
      if (method === 'initialize') {
        sendResult({
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'koda-game-dev-mcp', version: '2.0.0' },
          capabilities: { tools: {}, resources: {} },
        });
        return;
      }
      if (method === 'notifications/initialized' || method === 'ping') {
        sendResult({});
        return;
      }
      if (method === 'tools/list') {
        sendResult({ tools: MCP_TOOLS });
        return;
      }
      if (method === 'resources/list') {
        sendResult({
          resources: [
            {
              uri: 'koda://scene/current',
              name: 'Cena Atual do Editor Koda',
              mimeType: 'application/json',
            },
            {
              uri: 'koda://engine/capabilities',
              name: 'Formatos 3D, Ossos, FX e Backends',
              mimeType: 'application/json',
            },
          ],
        });
        return;
      }
      if (method === 'resources/read') {
        const uri = String(params.uri || '');
        if (uri === 'koda://scene/current') {
          sendResult({
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(latestSnapshot, null, 2) }],
          });
          return;
        }
        if (uri === 'koda://engine/capabilities') {
          sendResult({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(
                  {
                    formats3D: ['glb', 'gltf', 'fbx', 'obj', 'mtl', 'dae', 'stl', 'ply', '3ds', 'usdz'],
                    rigBones: ['hips', 'spine', 'head', 'armL', 'forearmL', 'armR', 'forearmR', 'legL', 'shinL', 'legR', 'shinR'],
                    effects3D: ['None', 'EmissiveGlow', 'RimHolo', 'PulseAura', 'TrailSparks', 'OutlineToon'],
                  },
                  null,
                  2
                ),
              },
            ],
          });
          return;
        }
        sendError(-32602, `Resource não encontrado: ${uri}`);
        return;
      }
      if (method === 'tools/call') {
        const toolName = String(params.name || '');
        const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;

        if (toolName === 'koda_get_scene') {
          sendResult({
            content: [{ type: 'text', text: JSON.stringify(latestSnapshot, null, 2) }],
          });
          return;
        }

        const toolToCmd: Record<string, KodaCommandType> = {
          koda_spawn_entity: 'spawn_entity',
          koda_update_entity: 'update_entity',
          koda_set_bone_pose: 'set_bone_pose',
          koda_create_animation: 'create_animation',
          koda_create_script: 'create_script',
          koda_set_material_fx: 'set_material_fx',
        };

        if (toolName in toolToCmd) {
          const cmd = enqueueCommand(toolToCmd[toolName], args, 'mcp');
          sendResult({
            content: [{ type: 'text', text: `Comando '${cmd.type}' enfileirado (id=${cmd.id}) para o editor.` }],
          });
          return;
        }

        if (toolName === 'koda_generate_tripo_3d') {
          const promptText = String(args.prompt || '').trim();
          if (!promptText) {
            sendError(-32602, 'Prompt obrigatório para Tripo 3D.');
            return;
          }
          const created = await createTripoTask(promptText);
          sendResult({
            content: [
              {
                type: 'text',
                text: `Tripo 3D task iniciada: ${created.taskId}. Consulte /api/v1/tripo/task/${created.taskId}`,
              },
            ],
          });
          return;
        }

        sendError(-32601, `Ferramenta MCP desconhecida: ${toolName}`);
        return;
      }

      sendError(-32601, `Método MCP não suportado: ${method}`);
    } catch (err) {
      sendError(-32000, err instanceof Error ? err.message : 'Erro interno MCP');
    }
  });

  // Web OAuth 2.0 Login Flows (OpenRouter PKCE sem Client ID + GitHub + Custom OAuth)
  app.get('/api/auth/oauth/url/:provider', (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase() as OAuthProviderId;
    if (provider !== 'openrouter' && provider !== 'github' && provider !== 'custom') {
      res.status(400).json({ error: 'Provedor OAuth inválido. Use openrouter, github ou custom.' });
      return;
    }

    const sid = getOrCreateSessionId(req, res);
    const redirectUri = getCallbackUrl(req);
    const state = crypto.randomBytes(20).toString('hex');

    if (provider === 'openrouter') {
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
      const pending: PendingOAuthState = {
        sid,
        provider: 'openrouter',
        codeVerifier,
        redirectUri,
        createdAt: Date.now(),
      };
      pendingOpenRouterBySid.set(sid, pending);
      pendingOAuthByState.set(state, pending);

      const authParams = new URLSearchParams({
        callback_url: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      res.json({
        provider: 'openrouter',
        url: `https://openrouter.ai/auth?${authParams.toString()}`,
        callbackUrl: redirectUri,
      });
      return;
    }

    if (provider === 'github') {
      const clientId = getSafeEnv('GITHUB_CLIENT_ID');
      if (!clientId) {
        res.status(400).json({
          error: 'GITHUB_CLIENT_ID não configurado no .env. Use Login Web (OpenRouter) ou defina GITHUB_CLIENT_ID nos Segredos.',
        });
        return;
      }
      pendingOAuthByState.set(state, { sid, provider: 'github', redirectUri, createdAt: Date.now() });
      const authParams = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'read:user',
        state,
      });
      res.json({
        provider: 'github',
        url: `https://github.com/login/oauth/authorize?${authParams.toString()}`,
        callbackUrl: redirectUri,
      });
      return;
    }

    const customClientId = getSafeEnv('OAUTH_CLIENT_ID');
    const customAuthUrl = getSafeEnv('OAUTH_PROVIDER_URL');
    if (!customClientId || !customAuthUrl) {
      res.status(400).json({
        error: 'Defina OAUTH_CLIENT_ID e OAUTH_PROVIDER_URL no .env para usar um provedor OAuth customizado.',
      });
      return;
    }
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    pendingOAuthByState.set(state, {
      sid,
      provider: 'custom',
      codeVerifier,
      redirectUri,
      createdAt: Date.now(),
    });
    const authParams = new URLSearchParams({
      response_type: 'code',
      client_id: customClientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    res.json({
      provider: 'custom',
      url: `${customAuthUrl}${customAuthUrl.includes('?') ? '&' : '?'}${authParams.toString()}`,
      callbackUrl: redirectUri,
    });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();
    const oauthErr = String(req.query.error_description || req.query.error || '').trim();
    const cookies = parseCookies(req);
    const cookieSid = cookies['koda_oauth_sid'];

    const sendPopupHtml = (ok: boolean, providerLabel: string, message: string) => {
      const safePayload = JSON.stringify({
        type: ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
        provider: providerLabel,
        error: ok ? undefined : message,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Koda Auth</title></head>
<body style="background:#090B0F;color:#E6E9EF;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center">
  <div style="max-width:420px;background:#11141B;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:24px">
    <h2 style="margin:0 0 8px;font-size:16px">${ok ? 'Autenticação Concluída' : 'Falha na Autenticação'}</h2>
    <p style="margin:0 0 16px;font-size:13px;color:#94A3B8">${message.replace(/</g, '&lt;')}</p>
    <button onclick="window.close()" style="background:#2563EB;color:#fff;border:none;border-radius:6px;padding:8px 16px;cursor:pointer;font-size:12px">Fechar janela</button>
  </div>
  <script>
    (function() {
      var data = ${safePayload};
      try {
        if (window.opener) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      setTimeout(function() { window.close(); }, ${ok ? 400 : 3500});
    })();
  </script>
</body>
</html>`);
    };

    if (oauthErr) {
      sendPopupHtml(false, 'oauth', `Provedor retornou erro: ${oauthErr}`);
      return;
    }

    if (!code) {
      sendPopupHtml(false, 'oauth', 'Código de autorização ausente na resposta.');
      return;
    }

    let pending: PendingOAuthState | undefined;
    if (state && pendingOAuthByState.has(state)) {
      pending = pendingOAuthByState.get(state);
      pendingOAuthByState.delete(state);
    } else if (cookieSid && pendingOpenRouterBySid.has(cookieSid)) {
      pending = pendingOpenRouterBySid.get(cookieSid);
      pendingOpenRouterBySid.delete(cookieSid);
    }

    if (!pending || Date.now() - pending.createdAt > 10 * 60 * 1000) {
      sendPopupHtml(false, 'oauth', 'Sessão de autenticação expirada ou inválida. Tente conectar novamente.');
      return;
    }

    try {
      const sid = pending.sid;
      const existing = oauthSessions.get(sid) ?? { updatedAt: Date.now() };

      if (pending.provider === 'openrouter') {
        const tokenRes = await fetch('https://openrouter.ai/api/v1/auth/keys', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            code_verifier: pending.codeVerifier,
            code_challenge_method: 'S256',
          }),
        });
        const tokenJson = (await tokenRes.json()) as { key?: string; error?: { message?: string }; message?: string };
        if (!tokenRes.ok || !tokenJson.key) {
          throw new Error(tokenJson.error?.message || tokenJson.message || `OpenRouter HTTP ${tokenRes.status}`);
        }
        oauthSessions.set(sid, {
          ...existing,
          openrouterToken: tokenJson.key,
          openrouterLabel: 'OpenRouter Web (OAuth)',
          updatedAt: Date.now(),
        });
        sendPopupHtml(true, 'openrouter', 'Conta OpenRouter conectada com sucesso! Claude, Codex, OpenCode e Gemini liberados.');
        return;
      }

      if (pending.provider === 'github') {
        const clientId = getSafeEnv('GITHUB_CLIENT_ID');
        const clientSecret = getSafeEnv('GITHUB_CLIENT_SECRET');
        if (!clientId || !clientSecret) {
          throw new Error('GITHUB_CLIENT_ID ou GITHUB_CLIENT_SECRET ausente no servidor.');
        }
        const ghRes = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: pending.redirectUri,
          }),
        });
        const ghJson = (await ghRes.json()) as { access_token?: string; error_description?: string };
        if (!ghRes.ok || !ghJson.access_token) {
          throw new Error(ghJson.error_description || `GitHub HTTP ${ghRes.status}`);
        }
        let ghLogin = 'GitHub User';
        try {
          const uRes = await fetch('https://api.github.com/user', {
            headers: { Authorization: `Bearer ${ghJson.access_token}`, 'User-Agent': 'KodaGameDev' },
          });
          if (uRes.ok) {
            const uJson = (await uRes.json()) as { login?: string };
            if (uJson.login) ghLogin = uJson.login;
          }
        } catch {
          // ignore profile fetch error
        }
        oauthSessions.set(sid, {
          ...existing,
          githubToken: ghJson.access_token,
          githubLogin: ghLogin,
          updatedAt: Date.now(),
        });
        sendPopupHtml(true, 'github', `Conta GitHub (@${ghLogin}) conectada ao GitHub Models!`);
        return;
      }

      const customClientId = getSafeEnv('OAUTH_CLIENT_ID');
      const customSecret = getSafeEnv('OAUTH_CLIENT_SECRET');
      const customTokenUrl = getSafeEnv('OAUTH_TOKEN_URL');
      if (!customClientId || !customTokenUrl) {
        throw new Error('OAUTH_CLIENT_ID ou OAUTH_TOKEN_URL não configurados.');
      }
      const bodyParams = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        client_id: customClientId,
      });
      if (customSecret) bodyParams.set('client_secret', customSecret);
      if (pending.codeVerifier) bodyParams.set('code_verifier', pending.codeVerifier);

      const cRes = await fetch(customTokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: bodyParams.toString(),
      });
      const cJson = (await cRes.json()) as { access_token?: string; error_description?: string };
      if (!cRes.ok || !cJson.access_token) {
        throw new Error(cJson.error_description || `OAuth Custom HTTP ${cRes.status}`);
      }
      oauthSessions.set(sid, {
        ...existing,
        customToken: cJson.access_token,
        customLabel: 'Conta OAuth Conectada',
        updatedAt: Date.now(),
      });
      sendPopupHtml(true, 'custom', 'Conta OAuth customizada conectada com sucesso!');
    } catch (err) {
      sendPopupHtml(false, pending.provider, err instanceof Error ? err.message : 'Erro ao trocar código OAuth.');
    }
  });

  app.post('/api/auth/oauth/disconnect', (req, res) => {
    if (!verifySameOriginOrHeader(req)) {
      res.status(403).json({ error: 'Origem não autorizada para desconectar sessão.' });
      return;
    }
    const { provider } = req.body as { provider?: OAuthProviderId | 'all' };
    const cookies = parseCookies(req);
    const sid = cookies['koda_oauth_sid'];
    if (sid && oauthSessions.has(sid)) {
      const sess = oauthSessions.get(sid)!;
      if (provider === 'openrouter') {
        delete sess.openrouterToken;
        delete sess.openrouterLabel;
      } else if (provider === 'github') {
        delete sess.githubToken;
        delete sess.githubLogin;
      } else if (provider === 'custom') {
        delete sess.customToken;
        delete sess.customLabel;
      } else {
        oauthSessions.delete(sid);
        res.json({ ok: true });
        return;
      }
      sess.updatedAt = Date.now();
      oauthSessions.set(sid, sess);
    }
    res.json({ ok: true });
  });

  // AI Status (booleans only, never returns keys or tokens!)
  app.get('/api/v1/ai/status', async (req, res) => {
    const [hasClaudeCli, hasCodexCli, hasOpencodeCli, hasOllamaCli] = await Promise.all([
      checkCliBinary('claude'),
      checkCliBinary('codex'),
      checkCliBinary('opencode'),
      checkCliBinary('ollama'),
    ]);
    const localBase = getSafeEnv('LOCAL_AI_BASE_URL') || 'http://127.0.0.1:11434';
    const sess = getSessionData(req);
    const hasOrOAuth = Boolean(sess?.openrouterToken);
    const hasGhOAuth = Boolean(sess?.githubToken);

    res.json({
      providers: {
        gemini: Boolean(getSafeEnv('GEMINI_API_KEY') || hasOrOAuth),
        claude: Boolean(getSafeEnv('ANTHROPIC_API_KEY') || hasOrOAuth || hasGhOAuth),
        codex: Boolean(getSafeEnv('OPENAI_API_KEY') || hasOrOAuth || hasGhOAuth),
        opencode: Boolean(getSafeEnv('OPENCODE_API_KEY') || getSafeEnv('OPENAI_API_KEY') || getSafeEnv('ANTHROPIC_API_KEY') || hasOrOAuth || hasGhOAuth),
        tripo3d: Boolean(getSafeEnv('TRIPO_API_KEY')),
        localConfigured: isAllowedLocalBaseUrl(localBase),
      },
      envKeys: {
        gemini: Boolean(getSafeEnv('GEMINI_API_KEY')),
        claude: Boolean(getSafeEnv('ANTHROPIC_API_KEY')),
        codex: Boolean(getSafeEnv('OPENAI_API_KEY')),
        opencode: Boolean(getSafeEnv('OPENCODE_API_KEY')),
        tripo3d: Boolean(getSafeEnv('TRIPO_API_KEY')),
      },
      oauth: {
        openrouter: hasOrOAuth,
        github: hasGhOAuth,
        githubLogin: sess?.githubLogin || null,
        custom: Boolean(sess?.customToken),
        githubConfigured: Boolean(getSafeEnv('GITHUB_CLIENT_ID') && getSafeEnv('GITHUB_CLIENT_SECRET')),
        customConfigured: Boolean(getSafeEnv('OAUTH_CLIENT_ID') && getSafeEnv('OAUTH_PROVIDER_URL') && getSafeEnv('OAUTH_TOKEN_URL')),
        callbackUrl: getCallbackUrl(req),
      },
      localModelDefault: getSafeEnv('LOCAL_AI_MODEL') || 'llama3.2',
      cliAvailable: {
        claude: hasClaudeCli,
        codex: hasCodexCli,
        opencode: hasOpencodeCli,
        ollama: hasOllamaCli,
      },
    });
  });

  async function callOpenRouterAssist(
    token: string,
    targetProvider: string,
    customModel: string | undefined,
    systemPrompt: string,
    userMessage: string
  ): Promise<string> {
    const modelMap: Record<string, string> = {
      gemini: 'google/gemini-2.5-flash',
      claude: 'anthropic/claude-sonnet-4',
      codex: 'openai/gpt-4o',
      opencode: 'qwen/qwen-2.5-coder-32b-instruct',
    };
    const chosen = customModel || modelMap[targetProvider] || 'openai/gpt-4o-mini';
    const apiRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'HTTP-Referer': getSafeEnv('APP_URL') || 'https://koda-game-dev.local',
        'X-Title': 'Koda Game Dev',
      },
      body: JSON.stringify({
        model: chosen,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    });
    const data = (await apiRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!apiRes.ok) throw new Error(data.error?.message || `OpenRouter HTTP ${apiRes.status}`);
    return data.choices?.[0]?.message?.content || '';
  }

  async function callGithubModelsAssist(
    token: string,
    customModel: string | undefined,
    systemPrompt: string,
    userMessage: string
  ): Promise<string> {
    const apiRes = await fetch('https://models.inference.ai.azure.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: customModel || 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    });
    const data = (await apiRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!apiRes.ok) throw new Error(data.error?.message || `GitHub Models HTTP ${apiRes.status}`);
    return data.choices?.[0]?.message?.content || '';
  }

  // Test Live AI Provider Connectivity
  app.post('/api/v1/ai/test', async (req, res) => {
    const { provider = 'gemini' } = req.body as { provider?: 'gemini' | 'claude' | 'codex' | 'opencode' | 'tripo3d' };
    const sess = getSessionData(req);
    try {
      if (provider === 'gemini') {
        const apiKey = getSafeEnv('GEMINI_API_KEY');
        if (apiKey) {
          const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
          try {
            const r = await ai.models.generateContent({ model: 'gemini-4-hydrogen', contents: 'Responda apenas: OK' });
            res.json({ ok: true, source: 'Chave GEMINI_API_KEY (.env)', message: `Gemini respondeu: ${(r.text || 'OK').slice(0, 40)}` });
            return;
          } catch (gemErr) {
            const msg = gemErr instanceof Error ? gemErr.message : String(gemErr);
            if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
              const r2 = await ai.models.generateContent({ model: 'gemini-3.1-flash-lite', contents: 'Responda apenas: OK' });
              res.json({ ok: true, source: 'Chave GEMINI_API_KEY (.env)', message: `Gemini respondeu: ${(r2.text || 'OK').slice(0, 40)}` });
              return;
            }
            throw gemErr;
          }
        }
        if (sess?.openrouterToken) {
          const txt = await callOpenRouterAssist(sess.openrouterToken, 'gemini', undefined, 'Responda curto.', 'Responda OK');
          res.json({ ok: true, source: 'Login Web (OpenRouter OAuth)', message: `Conectado: ${txt.slice(0, 40)}` });
          return;
        }
        res.status(400).json({ error: 'GEMINI_API_KEY ausente e nenhuma conta Web conectada.' });
        return;
      }

      if (provider === 'claude') {
        const apiKey = getSafeEnv('ANTHROPIC_API_KEY');
        if (apiKey) {
          const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: 16, messages: [{ role: 'user', content: 'Responda OK' }] }),
          });
          if (!r.ok) {
            const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
            throw new Error(j.error?.message || `HTTP ${r.status}`);
          }
          res.json({ ok: true, source: 'Chave ANTHROPIC_API_KEY (.env)', message: 'Claude conectado com sucesso!' });
          return;
        }
        if (sess?.openrouterToken) {
          await callOpenRouterAssist(sess.openrouterToken, 'claude', undefined, 'Curto.', 'OK');
          res.json({ ok: true, source: 'Login Web (OpenRouter OAuth)', message: 'Claude via OAuth conectado!' });
          return;
        }
        if (sess?.githubToken) {
          await callGithubModelsAssist(sess.githubToken, 'gpt-4o', 'Curto.', 'OK');
          res.json({ ok: true, source: 'GitHub OAuth', message: 'Conectado via GitHub Models!' });
          return;
        }
        res.status(400).json({ error: 'Sem ANTHROPIC_API_KEY e sem Login Web conectado.' });
        return;
      }

      if (provider === 'codex') {
        const apiKey = getSafeEnv('OPENAI_API_KEY');
        if (apiKey) {
          const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${apiKey}` } });
          if (!r.ok) throw new Error(`OpenAI HTTP ${r.status}`);
          res.json({ ok: true, source: 'Chave OPENAI_API_KEY (.env)', message: 'OpenAI/Codex conectado!' });
          return;
        }
        if (sess?.openrouterToken) {
          await callOpenRouterAssist(sess.openrouterToken, 'codex', undefined, 'Curto.', 'OK');
          res.json({ ok: true, source: 'Login Web (OpenRouter OAuth)', message: 'Codex via OAuth conectado!' });
          return;
        }
        if (sess?.githubToken) {
          await callGithubModelsAssist(sess.githubToken, 'gpt-4o', 'Curto.', 'OK');
          res.json({ ok: true, source: 'GitHub OAuth', message: 'Codex via GitHub Models conectado!' });
          return;
        }
        res.status(400).json({ error: 'Sem OPENAI_API_KEY e sem Login Web conectado.' });
        return;
      }

      if (provider === 'opencode') {
        const key = getSafeEnv('OPENCODE_API_KEY') || getSafeEnv('OPENAI_API_KEY');
        if (key) {
          res.json({ ok: true, source: 'Chave OPENCODE_API_KEY (.env)', message: 'Chave OpenCode configurada no servidor.' });
          return;
        }
        if (sess?.openrouterToken) {
          await callOpenRouterAssist(sess.openrouterToken, 'opencode', undefined, 'Curto.', 'OK');
          res.json({ ok: true, source: 'Login Web (OpenRouter OAuth)', message: 'OpenCode via OAuth conectado!' });
          return;
        }
        res.status(400).json({ error: 'Sem OPENCODE_API_KEY e sem Login Web conectado.' });
        return;
      }

      if (provider === 'tripo3d') {
        const key = getSafeEnv('TRIPO_API_KEY');
        if (!key) {
          res.status(400).json({ error: 'TRIPO_API_KEY não configurada no .env / Segredos.' });
          return;
        }
        const r = await fetch('https://api.tripo3d.ai/v2/openapi/user/balance', {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (!r.ok) throw new Error(`Tripo 3D HTTP ${r.status}`);
        res.json({ ok: true, source: 'TRIPO_API_KEY (.env)', message: 'Tripo 3D API autenticada com sucesso!' });
        return;
      }

      res.status(400).json({ error: 'Provedor inválido.' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Falha no teste de conexão.' });
    }
  });

  // Unified AI Coding & Game-Dev Assistant
  app.post('/api/v1/ai/assist', async (req, res) => {
    const {
      provider = 'gemini',
      prompt,
      model,
      localPreset = 'ollama',
      applyAutomatically = false,
      sceneSummary,
    } = req.body as {
      provider?: 'gemini' | 'claude' | 'codex' | 'opencode' | 'local';
      prompt?: string;
      model?: string;
      localPreset?: 'ollama' | 'lmstudio';
      applyAutomatically?: boolean;
      sceneSummary?: string;
    };

    const userPrompt = String(prompt || '').trim();
    if (!userPrompt) {
      res.status(400).json({ error: 'Prompt vazio.' });
      return;
    }

    const sess = getSessionData(req);
    const contextBlock = sceneSummary
      ? `Estado atual da cena:\n${sceneSummary.slice(0, 4000)}\n\nPedido do desenvolvedor:\n${userPrompt}`
      : `Projeto '${latestSnapshot.projectName}' (${latestSnapshot.mode}, ${latestSnapshot.entities.length} objetos).\n\nPedido do desenvolvedor:\n${userPrompt}`;

    try {
      let replyText = '';
      let usedSource = provider;

      if (provider === 'gemini') {
        const apiKey = getSafeEnv('GEMINI_API_KEY');
        if (apiKey) {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const chosenGeminiModel = model || 'gemini-4-hydrogen';
          try {
            const result = await ai.models.generateContent({
              model: chosenGeminiModel,
              contents: contextBlock,
              config: { systemInstruction: KODA_SYSTEM_PROMPT },
            });
            replyText = result.text || 'Sem resposta do Gemini.';
          } catch (gemErr) {
            const msg = gemErr instanceof Error ? gemErr.message : String(gemErr);
            if (!model && (msg.includes('503') || msg.includes('UNAVAILABLE'))) {
              const fallbackRes = await ai.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents: contextBlock,
                config: { systemInstruction: KODA_SYSTEM_PROMPT },
              });
              replyText = fallbackRes.text || 'Sem resposta do Gemini.';
            } else {
              throw gemErr;
            }
          }
        } else if (sess?.openrouterToken) {
          usedSource = 'gemini';
          replyText = await callOpenRouterAssist(sess.openrouterToken, 'gemini', model, KODA_SYSTEM_PROMPT, contextBlock);
        } else {
          res.status(400).json({
            error: 'GEMINI_API_KEY não configurada. Adicione nos Segredos (.env) ou faça Login Web na aba Contas & Conexões.',
          });
          return;
        }
      } else if (provider === 'claude') {
        const apiKey = getSafeEnv('ANTHROPIC_API_KEY');
        if (apiKey) {
          const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: model || 'claude-sonnet-4-20250514',
              max_tokens: 2048,
              system: KODA_SYSTEM_PROMPT,
              messages: [{ role: 'user', content: contextBlock }],
            }),
          });
          const data = (await apiRes.json()) as { content?: Array<{ text?: string }>; error?: { message?: string } };
          if (!apiRes.ok) throw new Error(data.error?.message || `Anthropic HTTP ${apiRes.status}`);
          replyText = data.content?.map((c) => c.text || '').join('\n') || '';
        } else if (sess?.openrouterToken) {
          replyText = await callOpenRouterAssist(sess.openrouterToken, 'claude', model, KODA_SYSTEM_PROMPT, contextBlock);
        } else if (sess?.githubToken) {
          replyText = await callGithubModelsAssist(sess.githubToken, model, KODA_SYSTEM_PROMPT, contextBlock);
        } else {
          res.status(400).json({
            error: 'Claude não conectado. Clique em "Entrar via Web (OAuth)" na aba Contas & Conexões ou defina ANTHROPIC_API_KEY nos Segredos.',
          });
          return;
        }
      } else if (provider === 'codex') {
        const apiKey = getSafeEnv('OPENAI_API_KEY');
        if (apiKey) {
          const apiRes = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: model || 'gpt-4o',
              messages: [
                { role: 'system', content: KODA_SYSTEM_PROMPT },
                { role: 'user', content: contextBlock },
              ],
            }),
          });
          const data = (await apiRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
          };
          if (!apiRes.ok) throw new Error(data.error?.message || `OpenAI HTTP ${apiRes.status}`);
          replyText = data.choices?.[0]?.message?.content || '';
        } else if (sess?.openrouterToken) {
          replyText = await callOpenRouterAssist(sess.openrouterToken, 'codex', model, KODA_SYSTEM_PROMPT, contextBlock);
        } else if (sess?.githubToken) {
          replyText = await callGithubModelsAssist(sess.githubToken, model, KODA_SYSTEM_PROMPT, contextBlock);
        } else {
          res.status(400).json({
            error: 'Codex/OpenAI não conectado. Faça Login Web (OpenRouter/GitHub) na aba Contas & Conexões ou defina OPENAI_API_KEY.',
          });
          return;
        }
      } else if (provider === 'opencode') {
        const openCodeKey = getSafeEnv('OPENCODE_API_KEY') || getSafeEnv('OPENAI_API_KEY');
        if (openCodeKey) {
          const apiRes = await fetch('https://opencode.ai/zen/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openCodeKey}`,
            },
            body: JSON.stringify({
              model: model || 'big-pickle',
              messages: [
                { role: 'system', content: KODA_SYSTEM_PROMPT },
                { role: 'user', content: contextBlock },
              ],
            }),
          });
          const data = (await apiRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
          };
          if (!apiRes.ok) throw new Error(data.error?.message || `OpenCode HTTP ${apiRes.status}`);
          replyText = data.choices?.[0]?.message?.content || '';
        } else if (sess?.openrouterToken) {
          replyText = await callOpenRouterAssist(sess.openrouterToken, 'opencode', model, KODA_SYSTEM_PROMPT, contextBlock);
        } else if (sess?.githubToken) {
          replyText = await callGithubModelsAssist(sess.githubToken, model, KODA_SYSTEM_PROMPT, contextBlock);
        } else {
          res.status(400).json({
            error: 'OpenCode não conectado. Faça Login Web (OAuth) na aba Contas & Conexões ou configure OPENCODE_API_KEY.',
          });
          return;
        }
      } else if (provider === 'local') {
        const envLocal = getSafeEnv('LOCAL_AI_BASE_URL');
        const base =
          envLocal && isAllowedLocalBaseUrl(envLocal)
            ? envLocal.replace(/\/$/, '')
            : localPreset === 'lmstudio'
            ? 'http://127.0.0.1:1234'
            : 'http://127.0.0.1:11434';
        const chosenModel = model || getSafeEnv('LOCAL_AI_MODEL') || 'llama3.2';

        if (localPreset === 'lmstudio') {
          const apiRes = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: chosenModel,
              messages: [
                { role: 'system', content: KODA_SYSTEM_PROMPT },
                { role: 'user', content: contextBlock },
              ],
            }),
          });
          const data = (await apiRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
          if (!apiRes.ok) throw new Error(`LM Studio HTTP ${apiRes.status}`);
          replyText = data.choices?.[0]?.message?.content || '';
        } else {
          const apiRes = await fetch(`${base}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: chosenModel,
              stream: false,
              messages: [
                { role: 'system', content: KODA_SYSTEM_PROMPT },
                { role: 'user', content: contextBlock },
              ],
            }),
          });
          const data = (await apiRes.json()) as { message?: { content?: string }; error?: string };
          if (!apiRes.ok) throw new Error(data.error || `Ollama HTTP ${apiRes.status}`);
          replyText = data.message?.content || '';
        }
      }

      const actions = extractKodaActions(replyText);
      if (applyAutomatically && actions.length > 0) {
        actions.forEach((act) => enqueueCommand(act.type, act.payload, `ai:${usedSource}`));
      }

      res.json({
        ok: true,
        provider: usedSource,
        text: replyText,
        actions,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Falha ao consultar provedor de IA.',
      });
    }
  });

  // Strictly allowlisted CLI Runner (never shell: true)
  app.post('/api/v1/cli/run', async (req, res) => {
    const { tool, prompt, model } = req.body as {
      tool?: 'claude' | 'codex' | 'opencode' | 'ollama';
      prompt?: string;
      model?: string;
    };
    const allowedBins = ['claude', 'codex', 'opencode', 'ollama'] as const;
    if (!tool || !allowedBins.includes(tool)) {
      res.status(400).json({ error: 'CLI não permitida. Use claude, codex, opencode ou ollama.' });
      return;
    }
    const cleanPrompt = String(prompt || '').trim().slice(0, 4000);
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Informe um prompt para enviar à CLI.' });
      return;
    }
    const available = await checkCliBinary(tool);
    if (!available) {
      res.status(404).json({
        error: `Binário '${tool}' não encontrado no PATH deste servidor. Instale localmente ou conecte via MCP (/api/mcp) ou API HTTP (/api/v1/ai/assist).`,
      });
      return;
    }

    const args =
      tool === 'claude'
        ? ['-p', cleanPrompt]
        : tool === 'codex'
        ? ['exec', cleanPrompt]
        : tool === 'opencode'
        ? ['run', cleanPrompt]
        : ['run', String(model || getSafeEnv('LOCAL_AI_MODEL') || 'llama3.2').replace(/[^a-zA-Z0-9._:/-]/g, ''), cleanPrompt];

    const child = spawn(tool, args, { shell: false, cwd: process.cwd() });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, 30000);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 32768) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 16384) stderr += chunk.toString('utf8');
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const actions = extractKodaActions(stdout);
      res.json({ ok: code === 0, exitCode: code, stdout, stderr, actions });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      res.status(500).json({ error: err.message });
    });
  });

  // Tripo 3D API v2 Proxy
  app.post('/api/v1/tripo/generate', async (req, res) => {
    const { prompt, imageBase64, imageType } = req.body as {
      prompt?: string;
      imageBase64?: string;
      imageType?: string;
    };
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt && !imageBase64) {
      res.status(400).json({ error: 'Informe uma descrição de texto ou imagem para gerar o modelo 3D no Tripo.' });
      return;
    }
    try {
      const created = await createTripoTask(cleanPrompt, imageBase64, imageType);
      res.status(201).json({ ok: true, taskId: created.taskId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro Tripo 3D' });
    }
  });

  app.get('/api/v1/tripo/task/:taskId', async (req, res) => {
    const apiKey = getSafeEnv('TRIPO_API_KEY');
    if (!apiKey) {
      res.status(400).json({ error: 'TRIPO_API_KEY não configurada.' });
      return;
    }
    const taskId = String(req.params.taskId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!taskId) {
      res.status(400).json({ error: 'taskId inválido.' });
      return;
    }
    try {
      const apiRes = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${taskId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const json = (await apiRes.json()) as {
        data?: {
          task_id?: string;
          status?: string;
          progress?: number;
          output?: { model?: string; pbr_model?: string; base_model?: string; rendered_image?: string };
        };
        message?: string;
      };
      if (!apiRes.ok || !json.data) {
        res.status(apiRes.status).json({ error: json.message || 'Erro ao consultar Tripo 3D' });
        return;
      }
      const d = json.data;
      const hasModel = Boolean(d.output?.pbr_model || d.output?.model || d.output?.base_model);
      res.json({
        taskId: d.task_id || taskId,
        status: d.status || 'queued',
        progress: d.progress ?? 0,
        previewImageUrl: d.output?.rendered_image || null,
        hasModel,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Erro de rede Tripo 3D' });
    }
  });

  app.get('/api/v1/tripo/model/:taskId', async (req, res) => {
    const apiKey = getSafeEnv('TRIPO_API_KEY');
    if (!apiKey) {
      res.status(400).json({ error: 'TRIPO_API_KEY não configurada.' });
      return;
    }
    const taskId = String(req.params.taskId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    try {
      const taskRes = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${taskId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const json = (await taskRes.json()) as {
        data?: { output?: { pbr_model?: string; model?: string; base_model?: string } };
      };
      const modelUrl = json.data?.output?.pbr_model || json.data?.output?.model || json.data?.output?.base_model;
      if (!modelUrl) {
        res.status(404).json({ error: 'Modelo GLB ainda não está pronto no Tripo 3D.' });
        return;
      }
      const parsedUrl = new URL(modelUrl);
      if (parsedUrl.protocol !== 'https:') {
        res.status(400).json({ error: 'URL de saída inválida.' });
        return;
      }
      const glbRes = await fetch(parsedUrl.toString());
      if (!glbRes.ok) {
        res.status(502).json({ error: `Falha ao baixar GLB (${glbRes.status})` });
        return;
      }
      const arr = Buffer.from(await glbRes.arrayBuffer());
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Content-Disposition', `attachment; filename="tripo_${taskId}.glb"`);
      res.send(arr);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Falha ao baixar modelo Tripo 3D' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const idx = path.join(distPath, 'index.html');
      if (fs.existsSync(idx)) res.sendFile(idx);
      else res.status(404).send('Build dist não encontrado.');
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Koda Game Dev Server rodando em http://${HOST}:${PORT}`);
  });
}

main().catch((err) => {
  console.error('Erro fatal ao iniciar Koda Server:', err);
  process.exit(1);
});
