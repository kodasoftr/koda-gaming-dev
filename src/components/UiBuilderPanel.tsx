import React, { useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Gauge,
  Image as ImageIcon,
  Layers,
  MousePointerClick,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  GameUIAction,
  GameUIElement,
  GameUIElementType,
  GameUIVisibility,
} from '../types/engine';

interface UiBuilderPanelProps {
  elements: GameUIElement[];
  projectName: string;
  onChangeElements: (next: GameUIElement[]) => void;
  onTogglePlay: () => void;
}

const DEFAULT_COLORS: Record<GameUIElementType, { bg: string; text: string; border: string; accent: string }> = {
  panel: { bg: '#0F172A', text: '#F8FAFC', border: '#334155', accent: '#3B82F6' },
  text: { bg: 'transparent', text: '#F8FAFC', border: 'transparent', accent: '#38BDF8' },
  button: { bg: '#2563EB', text: '#FFFFFF', border: '#60A5FA', accent: '#1D4ED8' },
  bar: { bg: '#1E293B', text: '#FFFFFF', border: '#475569', accent: '#10B981' },
  image: { bg: '#090B0F', text: '#E2E8F0', border: '#334155', accent: '#38BDF8' },
};

const VAR_CHIPS = [
  { label: '{hp}', title: 'Vida atual do P1' },
  { label: '{maxHp}', title: 'Vida máxima do P1' },
  { label: '{score}', title: 'Pontuação' },
  { label: '{ko}', title: 'Inimigos derrotados' },
  { label: '{enemies}', title: 'Inimigos vivos' },
  { label: '{spawners}', title: 'Caixas restantes' },
  { label: '{time}', title: 'Tempo decorrido' },
];

export const UiBuilderPanel: React.FC<UiBuilderPanelProps> = ({
  elements,
  projectName,
  onChangeElements,
  onTogglePlay,
}) => {
  const [selectedUiId, setSelectedUiId] = useState<string | null>(elements[0]?.id ?? null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const selected = elements.find((el) => el.id === selectedUiId) ?? null;

  const updateSelected = (updater: (el: GameUIElement) => GameUIElement) => {
    if (!selectedUiId) return;
    onChangeElements(elements.map((el) => (el.id === selectedUiId ? updater(el) : el)));
  };

  const addElement = (type: GameUIElementType) => {
    const id = `ui_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const c = DEFAULT_COLORS[type];
    const base: GameUIElement = {
      id,
      name:
        type === 'panel'
          ? `Painel_${elements.length + 1}`
          : type === 'text'
          ? `Texto_${elements.length + 1}`
          : type === 'button'
          ? `Botao_${elements.length + 1}`
          : type === 'bar'
          ? `BarraVida_${elements.length + 1}`
          : `Imagem_${elements.length + 1}`,
      type,
      x: 50,
      y: 50,
      width: type === 'panel' ? 280 : type === 'bar' ? 210 : type === 'button' ? 160 : type === 'image' ? 96 : 200,
      height: type === 'panel' ? 160 : type === 'bar' ? 24 : type === 'button' ? 40 : type === 'image' ? 96 : 34,
      text:
        type === 'text'
          ? 'Pontos: {score}'
          : type === 'button'
          ? 'Reiniciar Fase'
          : type === 'bar'
          ? 'HP {hp}/{maxHp}'
          : type === 'panel'
          ? ''
          : '',
      bindVar: type === 'bar' ? 'hp' : type === 'text' ? 'score' : 'none',
      bgColor: c.bg,
      textColor: c.text,
      borderColor: c.border,
      accentColor: c.accent,
      fontSize: type === 'text' ? 16 : 13,
      borderRadius: type === 'bar' ? 999 : 8,
      opacity: type === 'panel' ? 0.88 : 1,
      action: type === 'button' ? 'restart_game' : 'none',
      visible: true,
      visibilityRule: 'always',
    };
    onChangeElements([...elements, base]);
    setSelectedUiId(id);
  };

  const applyTemplate = (kind: 'hud_combat' | 'main_menu' | 'end_screens') => {
    const ts = Date.now();
    if (kind === 'hud_combat') {
      const tpl: GameUIElement[] = [
        {
          id: `ui_${ts}_panel`,
          name: 'HUD_Topo_Esq',
          type: 'panel',
          x: 19,
          y: 13,
          width: 260,
          height: 82,
          bgColor: '#090D16',
          textColor: '#FFFFFF',
          borderColor: '#334155',
          borderRadius: 10,
          opacity: 0.86,
          visible: true,
          visibilityRule: 'when_playing',
        },
        {
          id: `ui_${ts}_hpbar`,
          name: 'Barra_Vida_P1',
          type: 'bar',
          x: 19,
          y: 10,
          width: 228,
          height: 22,
          text: 'VIDA {hp}/{maxHp}',
          bindVar: 'hp',
          bgColor: '#1E293B',
          textColor: '#FFFFFF',
          borderColor: '#475569',
          accentColor: '#10B981',
          fontSize: 11,
          borderRadius: 999,
          opacity: 1,
          visible: true,
          visibilityRule: 'when_playing',
        },
        {
          id: `ui_${ts}_score`,
          name: 'Placar_Texto',
          type: 'text',
          x: 19,
          y: 17,
          width: 228,
          height: 24,
          text: 'Pontos: {score}  |  K.O.: {ko}',
          bindVar: 'score',
          bgColor: 'transparent',
          textColor: '#FDE047',
          borderColor: 'transparent',
          fontSize: 13,
          borderRadius: 4,
          opacity: 1,
          visible: true,
          visibilityRule: 'when_playing',
        },
        {
          id: `ui_${ts}_pausebtn`,
          name: 'Botao_Pausar',
          type: 'button',
          x: 91,
          y: 12,
          width: 96,
          height: 32,
          text: 'Pausar',
          bgColor: '#1E293B',
          textColor: '#F8FAFC',
          borderColor: '#64748B',
          fontSize: 12,
          borderRadius: 6,
          opacity: 0.95,
          action: 'toggle_pause',
          visible: true,
          visibilityRule: 'always',
        },
      ];
      onChangeElements([...elements, ...tpl]);
      setSelectedUiId(tpl[0].id);
      return;
    }

    if (kind === 'main_menu') {
      const menuPanelId = `ui_${ts}_menu_bg`;
      const tpl: GameUIElement[] = [
        {
          id: menuPanelId,
          name: 'Menu_Principal_Card',
          type: 'panel',
          x: 50,
          y: 50,
          width: 340,
          height: 210,
          bgColor: '#0B1120',
          textColor: '#FFFFFF',
          borderColor: '#3B82F6',
          borderRadius: 14,
          opacity: 0.94,
          visible: true,
          visibilityRule: 'always',
        },
        {
          id: `ui_${ts}_menu_title`,
          name: 'Titulo_Jogo',
          type: 'text',
          x: 50,
          y: 38,
          width: 300,
          height: 36,
          text: projectName,
          bgColor: 'transparent',
          textColor: '#FFFFFF',
          borderColor: 'transparent',
          fontSize: 22,
          borderRadius: 4,
          opacity: 1,
          visible: true,
          visibilityRule: 'always',
        },
        {
          id: `ui_${ts}_menu_sub`,
          name: 'Subtitulo_Menu',
          type: 'text',
          x: 50,
          y: 47,
          width: 280,
          height: 24,
          text: 'Clique em Começar para entrar na arena',
          bgColor: 'transparent',
          textColor: '#94A3B8',
          borderColor: 'transparent',
          fontSize: 12,
          borderRadius: 4,
          opacity: 1,
          visible: true,
          visibilityRule: 'always',
        },
        {
          id: `ui_${ts}_menu_play`,
          name: 'Botao_Comecar',
          type: 'button',
          x: 50,
          y: 58,
          width: 190,
          height: 40,
          text: 'Começar Jogo',
          bgColor: '#2563EB',
          textColor: '#FFFFFF',
          borderColor: '#60A5FA',
          fontSize: 14,
          borderRadius: 8,
          opacity: 1,
          action: 'hide_target',
          actionTargetId: menuPanelId,
          visible: true,
          visibilityRule: 'always',
        },
      ];
      onChangeElements([...elements, ...tpl]);
      setSelectedUiId(menuPanelId);
      return;
    }

    const tpl: GameUIElement[] = [
      {
        id: `ui_${ts}_win`,
        name: 'Aviso_Vitoria',
        type: 'button',
        x: 50,
        y: 38,
        width: 290,
        height: 54,
        text: 'VITÓRIA! ({score} pts) · Reiniciar',
        bgColor: '#065F46',
        textColor: '#ECFDF5',
        borderColor: '#34D399',
        fontSize: 14,
        borderRadius: 10,
        opacity: 0.96,
        action: 'restart_game',
        visible: true,
        visibilityRule: 'when_won',
      },
      {
        id: `ui_${ts}_lose`,
        name: 'Aviso_Derrota',
        type: 'button',
        x: 50,
        y: 38,
        width: 290,
        height: 54,
        text: 'GAME OVER · Tentar de Novo',
        bgColor: '#7F1D1D',
        textColor: '#FEF2F2',
        borderColor: '#F87171',
        fontSize: 14,
        borderRadius: 10,
        opacity: 0.96,
        action: 'restart_game',
        visible: true,
        visibilityRule: 'when_gameover',
      },
    ];
    onChangeElements([...elements, ...tpl]);
    setSelectedUiId(tpl[0].id);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (!draggingId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100 + dragOffsetRef.current.dx;
    const rawY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100 + dragOffsetRef.current.dy;
    const nx = Math.max(4, Math.min(96, Math.round(rawX)));
    const ny = Math.max(5, Math.min(95, Math.round(rawY)));
    onChangeElements(elements.map((el) => (el.id === draggingId ? { ...el, x: nx, y: ny } : el)));
  };

  const handleUploadUiImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && selected) {
        updateSelected((el) => ({ ...el, imageUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const duplicateSelected = () => {
    if (!selected) return;
    const copy: GameUIElement = {
      ...JSON.parse(JSON.stringify(selected)),
      id: `ui_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${selected.name}_Copia`,
      x: Math.min(92, selected.x + 5),
      y: Math.min(92, selected.y + 5),
    };
    onChangeElements([...elements, copy]);
    setSelectedUiId(copy.id);
  };

  const previewText = (txt?: string) =>
    (txt || '')
      .replace(/\{hp\}/g, '180')
      .replace(/\{maxHp\}/g, '200')
      .replace(/\{score\}/g, '450')
      .replace(/\{ko\}/g, '6')
      .replace(/\{enemies\}/g, '4')
      .replace(/\{spawners\}/g, '5')
      .replace(/\{time\}/g, '18.4s');

  return (
    <div className="h-full flex bg-[#090B0F] text-xs overflow-hidden">
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadUiImage(f);
          e.target.value = '';
        }}
      />

      {/* Coluna Esquerda: Ferramentas e Templates 1-Clique */}
      <div className="w-[235px] bg-[#11141B] border-r border-white/[0.08] p-3 flex flex-col gap-3 overflow-y-auto shrink-0">
        <div>
          <h2 className="font-display text-xs font-semibold text-white">Construtor de Interface (UI)</h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Arraste elementos para montar HUD, menus, barras de vida e botões do seu jogo.
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-slate-300">Adicionar Elemento</span>
          <div className="grid grid-cols-1 gap-1.5">
            {(
              [
                { type: 'text', label: '+ Texto / Placar', icon: Type },
                { type: 'button', label: '+ Botão Interativo', icon: MousePointerClick },
                { type: 'bar', label: '+ Barra de Vida (HP)', icon: Gauge },
                { type: 'panel', label: '+ Painel / Fundo', icon: Square },
                { type: 'image', label: '+ Imagem / Ícone PNG', icon: ImageIcon },
              ] as const
            ).map(({ type, label, icon: Icon }) => (
              <button
                key={type}
                type="button"
                onClick={() => addElement(type)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-[#161A23] hover:bg-blue-600/20 border border-white/10 hover:border-blue-500/40 text-slate-200 text-left transition-colors"
              >
                <Icon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
          <span className="text-[11px] font-medium text-slate-300">Templates Prontos (1 Clique)</span>
          <button
            type="button"
            onClick={() => applyTemplate('hud_combat')}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-emerald-200 text-left"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" /> HUD Combate + Vida + K.O.
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('main_menu')}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/35 text-blue-200 text-left"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" /> Menu Inicial ("Começar")
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('end_screens')}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-purple-600/15 hover:bg-purple-600/25 border border-purple-500/35 text-purple-200 text-left"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" /> Telas Vitória / Game Over
          </button>
        </div>

        <div className="space-y-1 pt-2 border-t border-white/[0.08] flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-300">Camadas ({elements.length})</span>
            {elements.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeElements([]);
                  setSelectedUiId(null);
                }}
                className="text-[10px] text-slate-400 hover:text-red-300"
              >
                Limpar tudo
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {elements.map((el) => (
              <div
                key={el.id}
                onClick={() => setSelectedUiId(el.id)}
                className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer border ${
                  selectedUiId === el.id
                    ? 'bg-blue-600/20 border-blue-500/50 text-white'
                    : 'bg-[#090B0F] border-white/[0.06] text-slate-300 hover:border-white/20'
                }`}
              >
                <span className="truncate">{el.name}</span>
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onChangeElements(elements.map((x) => (x.id === el.id ? { ...x, visible: !x.visible } : x)));
                  }}
                  className="p-0.5 text-slate-400 hover:text-white"
                >
                  {el.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Centro: Canvas Visual 16:9 Arrastar & Soltar */}
      <div className="flex-1 flex flex-col p-4 bg-[#07090D] min-w-0">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[11px] text-slate-400">
            Canvas da Interface do Jogo (16:9) · Clique e arraste para posicionar · Testado automaticamente ao apertar{' '}
            <span className="text-white font-medium">Jogar</span>
          </div>
          <button
            type="button"
            onClick={onTogglePlay}
            className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium"
          >
            Testar UI no Play
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center min-h-0">
          <div
            ref={canvasRef}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
            onClick={() => setSelectedUiId(null)}
            style={{ aspectRatio: '16 / 9' }}
            className="relative w-full max-w-[820px] max-h-full bg-[#0E131D] border border-white/15 rounded-lg overflow-hidden shadow-2xl select-none"
          >
            {/* Grade de alinhamento sutil */}
            <div
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #334155 1px, transparent 1px), linear-gradient(to bottom, #334155 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
            />

            {elements.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-500 gap-1">
                <Layers className="w-7 h-7 text-slate-600" />
                <span className="text-xs">Adicione elementos ou clique em um Template à esquerda</span>
              </div>
            )}

            {elements.map((el) => {
              if (!el.visible) return null;
              const isSel = selectedUiId === el.id;
              return (
                <div
                  key={el.id}
                  onPointerDown={(ev) => {
                    ev.stopPropagation();
                    setSelectedUiId(el.id);
                    setDraggingId(el.id);
                    if (canvasRef.current) {
                      const rect = canvasRef.current.getBoundingClientRect();
                      const pointerX = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                      const pointerY = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100;
                      dragOffsetRef.current = { dx: el.x - pointerX, dy: el.y - pointerY };
                    }
                  }}
                  onClick={(ev) => ev.stopPropagation()}
                  style={{
                    left: `${el.x}%`,
                    top: `${el.y}%`,
                    width: `${el.width}px`,
                    height: `${el.height}px`,
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: el.bgColor,
                    color: el.textColor,
                    borderColor: isSel ? '#FACC15' : el.borderColor || 'transparent',
                    borderWidth: isSel ? 2 : el.borderColor && el.borderColor !== 'transparent' ? 1 : 0,
                    borderStyle: 'solid',
                    borderRadius: `${el.borderRadius ?? 6}px`,
                    opacity: el.opacity ?? 1,
                    fontSize: `${el.fontSize ?? 13}px`,
                  }}
                  className="absolute cursor-move flex items-center justify-center overflow-hidden shadow-md"
                >
                  {el.type === 'bar' ? (
                    <div className="relative w-full h-full flex items-center justify-center">
                      <div
                        className="absolute inset-y-0 left-0 transition-all"
                        style={{ width: '82%', backgroundColor: el.accentColor || '#10B981' }}
                      />
                      <span className="relative z-10 font-mono font-semibold drop-shadow">
                        {previewText(el.text || 'HP {hp}/{maxHp}')}
                      </span>
                    </div>
                  ) : el.type === 'image' ? (
                    el.imageUrl ? (
                      <img src={el.imageUrl} alt={el.name} className="w-full h-full object-contain pointer-events-none" />
                    ) : (
                      <span className="text-[10px] text-slate-400">Sem imagem</span>
                    )
                  ) : el.type === 'panel' ? (
                    el.text ? (
                      <span className="px-2 text-center font-medium">{previewText(el.text)}</span>
                    ) : null
                  ) : (
                    <span className="px-2 text-center font-semibold truncate">{previewText(el.text)}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Direita: Inspetor do Elemento UI */}
      <div className="w-[260px] bg-[#11141B] border-l border-white/[0.08] p-3 overflow-y-auto space-y-3 shrink-0">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
          <span className="font-display font-semibold text-white">Propriedades da UI</span>
          {selected && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={duplicateSelected}
                title="Duplicar elemento"
                className="p-1 rounded hover:bg-white/10 text-slate-300"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeElements(elements.filter((x) => x.id !== selected.id));
                  setSelectedUiId(null);
                }}
                title="Excluir elemento"
                className="p-1 rounded hover:bg-red-500/20 text-red-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {!selected ? (
          <p className="text-slate-500">Selecione um elemento no canvas ou na lista de camadas para editar.</p>
        ) : (
          <div className="space-y-2.5 text-[11px]">
            <label className="flex flex-col gap-1 text-slate-300">
              Nome
              <input
                value={selected.name}
                onChange={(e) => updateSelected((el) => ({ ...el, name: e.target.value }))}
                className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 text-white"
              />
            </label>

            {selected.type !== 'image' && (
              <div className="space-y-1">
                <label className="flex flex-col gap-1 text-slate-300">
                  Texto (suporta variáveis dinâmicas)
                  <input
                    value={selected.text ?? ''}
                    onChange={(e) => updateSelected((el) => ({ ...el, text: e.target.value }))}
                    className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 text-white"
                  />
                </label>
                <div className="flex flex-wrap gap-1">
                  {VAR_CHIPS.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      title={c.title}
                      onClick={() =>
                        updateSelected((el) => ({ ...el, text: `${el.text ?? ''}${el.text ? ' ' : ''}${c.label}` }))
                      }
                      className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-blue-600/30 text-[10px] font-mono text-sky-300"
                    >
                      +{c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selected.type === 'image' && (
              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200"
              >
                <Upload className="w-3.5 h-3.5" /> Enviar PNG / Imagem
              </button>
            )}

            <div className="grid grid-cols-2 gap-1.5 text-slate-300">
              <label className="flex flex-col gap-0.5">
                Pos X (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={selected.x}
                  onChange={(e) => updateSelected((el) => ({ ...el, x: Number(e.target.value) || 0 }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                Pos Y (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={selected.y}
                  onChange={(e) => updateSelected((el) => ({ ...el, y: Number(e.target.value) || 0 }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                Largura (px)
                <input
                  type="number"
                  min={20}
                  max={900}
                  value={selected.width}
                  onChange={(e) => updateSelected((el) => ({ ...el, width: Math.max(20, Number(e.target.value) || 80) }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                Altura (px)
                <input
                  type="number"
                  min={12}
                  max={600}
                  value={selected.height}
                  onChange={(e) => updateSelected((el) => ({ ...el, height: Math.max(12, Number(e.target.value) || 30) }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-slate-300">
              <label className="flex flex-col gap-0.5">
                Fundo
                <input
                  type="color"
                  value={selected.bgColor === 'transparent' ? '#090B0F' : selected.bgColor}
                  onChange={(e) => updateSelected((el) => ({ ...el, bgColor: e.target.value }))}
                  className="w-full h-7 rounded bg-[#090B0F] border border-white/10 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                Texto
                <input
                  type="color"
                  value={selected.textColor}
                  onChange={(e) => updateSelected((el) => ({ ...el, textColor: e.target.value }))}
                  className="w-full h-7 rounded bg-[#090B0F] border border-white/10 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                {selected.type === 'bar' ? 'Barra' : 'Borda'}
                <input
                  type="color"
                  value={
                    selected.type === 'bar'
                      ? selected.accentColor || '#10B981'
                      : selected.borderColor && selected.borderColor !== 'transparent'
                      ? selected.borderColor
                      : '#334155'
                  }
                  onChange={(e) =>
                    updateSelected((el) =>
                      el.type === 'bar' ? { ...el, accentColor: e.target.value } : { ...el, borderColor: e.target.value }
                    )
                  }
                  className="w-full h-7 rounded bg-[#090B0F] border border-white/10 cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-slate-300">
              <label className="flex flex-col gap-0.5">
                Fonte (px)
                <input
                  type="number"
                  min={9}
                  max={48}
                  value={selected.fontSize ?? 13}
                  onChange={(e) => updateSelected((el) => ({ ...el, fontSize: Number(e.target.value) || 13 }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                Arredondamento
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={selected.borderRadius ?? 6}
                  onChange={(e) => updateSelected((el) => ({ ...el, borderRadius: Number(e.target.value) || 0 }))}
                  className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 font-mono text-white"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-slate-300">
              Quando exibir no Play Mode
              <select
                value={selected.visibilityRule ?? 'always'}
                onChange={(e) =>
                  updateSelected((el) => ({ ...el, visibilityRule: e.target.value as GameUIVisibility }))
                }
                className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 text-white"
              >
                <option value="always">Sempre visível</option>
                <option value="when_playing">Durante gameplay ativo</option>
                <option value="when_won">Somente ao vencer</option>
                <option value="when_gameover">Somente no Game Over</option>
              </select>
            </label>

            {selected.type === 'button' && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                <label className="flex flex-col gap-1 text-slate-300">
                  Ação ao Clicar no Botão
                  <select
                    value={selected.action ?? 'none'}
                    onChange={(e) => updateSelected((el) => ({ ...el, action: e.target.value as GameUIAction }))}
                    className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 text-white"
                  >
                    <option value="none">Nenhuma</option>
                    <option value="restart_game">Reiniciar Fase</option>
                    <option value="toggle_pause">Pausar / Retomar Jogo</option>
                    <option value="stop_play">Sair do Play Mode</option>
                    <option value="hide_target">Ocultar Painel / Elemento</option>
                    <option value="show_target">Mostrar Painel / Elemento</option>
                  </select>
                </label>

                {(selected.action === 'hide_target' || selected.action === 'show_target') && (
                  <label className="flex flex-col gap-1 text-slate-300">
                    Elemento Alvo
                    <select
                      value={selected.actionTargetId ?? ''}
                      onChange={(e) => updateSelected((el) => ({ ...el, actionTargetId: e.target.value }))}
                      className="bg-[#090B0F] border border-white/10 rounded px-2 py-1 text-white"
                    >
                      <option value="">Selecionar...</option>
                      {elements.map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
