import React, { useRef, useState } from 'react';
import {
  Box,
  Car,
  Download,
  Folder,
  FolderOpen,
  Gamepad2,
  Ghost,
  ImagePlus,
  Plus,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Sword,
  Trash2,
  Upload,
} from 'lucide-react';
import { PROJECT_ICON_OPTIONS, processGameIconFile } from '../utils/projectStorage';
import type { KodaProject, ProjectIconId } from '../types/engine';

interface ProjectIconGlyphProps {
  iconId: ProjectIconId;
  color: string;
  customIconUrl?: string;
  sizeClass?: string;
}

export const ProjectIconGlyph: React.FC<ProjectIconGlyphProps> = ({
  iconId,
  color,
  customIconUrl,
  sizeClass = 'w-6 h-6',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  if (customIconUrl && !imgFailed) {
    return (
      <img
        src={customIconUrl}
        alt="Ícone do projeto"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded object-cover`}
      />
    );
  }
  const props = { className: sizeClass, style: { color } };
  switch (iconId) {
    case 'sword':
      return <Sword {...props} />;
    case 'rocket':
      return <Rocket {...props} />;
    case 'box':
      return <Box {...props} />;
    case 'ghost':
      return <Ghost {...props} />;
    case 'car':
      return <Car {...props} />;
    case 'shield':
      return <Shield {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'gamepad':
    default:
      return <Gamepad2 {...props} />;
  }
};

interface ProjectHubProps {
  projects: KodaProject[];
  onOpenProject: (project: KodaProject) => void;
  onCreateProject: (
    name: string,
    mode: '3D' | '2D',
    iconId: ProjectIconId,
    iconColor: string,
    customIconUrl?: string
  ) => void;
  onImportProjectFile: (file: File) => void;
  onUpdateProject: (updated: KodaProject) => void;
  onDeleteProject: (projectId: string) => void;
  onRestoreDemos?: () => void;
  importError: string | null;
}

type ModeFilter = 'all' | '3D' | '2D';

export const ProjectHub: React.FC<ProjectHubProps> = ({
  projects,
  onOpenProject,
  onCreateProject,
  onImportProjectFile,
  onUpdateProject,
  onDeleteProject,
  onRestoreDemos,
  importError,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(projects[0]?.id ?? null);
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<KodaProject | null>(null);

  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<'3D' | '2D'>('3D');
  const [newIconId, setNewIconId] = useState<ProjectIconId>('gamepad');
  const [newIconColor, setNewIconColor] = useState('#3B82F6');
  const [newCustomIconUrl, setNewCustomIconUrl] = useState<string | undefined>(undefined);
  const [iconError, setIconError] = useState<string | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const newIconFileRef = useRef<HTMLInputElement | null>(null);
  const selectedIconFileRef = useRef<HTMLInputElement | null>(null);

  const selectedProject = projects.find((p) => p.id === selectedId) ?? null;
  const visibleProjects = projects.filter((p) => {
    const matchesSearch = p.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchesMode = modeFilter === 'all' || p.mode === modeFilter;
    return matchesSearch && matchesMode;
  });

  const handleConfirmCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim() || `Projeto_${projects.length + 1}`;
    onCreateProject(clean, newMode, newIconId, newIconColor, newCustomIconUrl);
    setNewName('');
    setNewCustomIconUrl(undefined);
    setIconError(null);
    setShowCreateModal(false);
  };

  const handlePickNewIcon = async (file: File) => {
    try {
      setIconError(null);
      const url = await processGameIconFile(file);
      setNewCustomIconUrl(url);
    } catch (err) {
      setIconError(err instanceof Error ? err.message : 'Erro ao processar imagem do ícone.');
    }
  };

  const handlePickSelectedProjectIcon = async (file: File) => {
    if (!selectedProject) return;
    try {
      setIconError(null);
      const url = await processGameIconFile(file);
      onUpdateProject({
        ...selectedProject,
        customIconUrl: url,
        updatedAt: new Date().toLocaleDateString('pt-BR'),
      });
    } catch (err) {
      setIconError(err instanceof Error ? err.message : 'Erro ao processar imagem do ícone.');
    }
  };

  const handleExportProject = (proj: KodaProject) => {
    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name.replace(/\s+/g, '_')}.kproj`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#E6E9EF] flex flex-col">
      <input
        ref={importInputRef}
        type="file"
        accept=".kproj,.kscene,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportProjectFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={newIconFileRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.ico,.bmp,.svg,.avif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePickNewIcon(f);
          e.target.value = '';
        }}
      />
      <input
        ref={selectedIconFileRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.ico,.bmp,.svg,.avif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePickSelectedProjectIcon(f);
          e.target.value = '';
        }}
      />

      {/* Top Bar Contract: Brand — Text Links — 1 Primary Action */}
      <header className="h-14 flex items-center justify-between gap-8 px-6 bg-[#11141B] border-b border-white/[0.08] shrink-0">
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Koda Game Dev
        </a>

        <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Importar Projeto
          </button>
          {onRestoreDemos && (
            <button
              type="button"
              onClick={onRestoreDemos}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Restaurar Demos
            </button>
          )}
        </nav>

        <div className="shrink-0">
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Novo Projeto
          </button>
        </div>
      </header>

      {/* Workspace Central */}
      <main className="flex-1 max-w-[1160px] w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold text-white tracking-tight text-balance">
              Projetos do Estúdio
            </h1>
            <p className="text-xs text-slate-400">
              {projects.length} projeto(s) salvo(s) · Compilação Windows (Visual Studio / Kotlin), Android & iOS (KMP), WebGPU e Linux
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Filtro segmentado */}
            <div className="flex items-center gap-1 p-1 bg-[#11141B] border border-white/[0.08] rounded-md">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: '3D', label: '3D' },
                  { id: '2D', label: '2D' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setModeFilter(tab.id)}
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    modeFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar projeto..."
                className="w-48 bg-[#11141B] border border-white/[0.08] rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              onClick={() => importInputRef.current?.click()}
              className="sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#11141B] border border-white/[0.08] text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" /> Importar
            </button>
          </div>
        </div>

        {/* Barra de ações contextuais do projeto selecionado */}
        {selectedProject && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#11141B] border border-white/[0.08]">
            <div className="flex items-center gap-2.5 text-xs min-w-0">
              <ProjectIconGlyph
                iconId={selectedProject.iconId}
                color={selectedProject.iconColor}
                customIconUrl={selectedProject.customIconUrl}
                sizeClass="w-4 h-4 shrink-0"
              />
              <span className="font-display font-semibold text-white truncate">
                {selectedProject.name}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
                {selectedProject.mode} · {selectedProject.entities.length} objetos
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => onOpenProject(selectedProject)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Abrir no Editor
              </button>
              <button
                onClick={() => selectedIconFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5 text-sky-400" /> Alterar Ícone (PNG/Img)
              </button>
              <button
                onClick={() => handleExportProject(selectedProject)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Exportar .kproj
              </button>
              <button
                onClick={() => setDeleteTarget(selectedProject)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-xs font-medium text-red-300 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" /> Excluir
              </button>
            </div>
          </div>
        )}

        {(importError || iconError) && (
          <div className="px-4 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            {importError || iconError}
          </div>
        )}

        {visibleProjects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/[0.12] bg-[#11141B] py-16 text-center space-y-3">
            <Folder className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-medium text-slate-200">Nenhum projeto encontrado</p>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Crie um novo projeto 3D/2D, importe um arquivo .kproj existente ou restaure as demos padrão.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Criar Projeto
              </button>
              {projects.length === 0 && onRestoreDemos && (
                <button
                  onClick={onRestoreDemos}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 whitespace-nowrap"
                >
                  Restaurar Demos
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleProjects.map((proj) => {
              const isSelected = proj.id === selectedId;
              return (
                <div
                  key={proj.id}
                  onClick={() => setSelectedId(proj.id)}
                  onDoubleClick={() => onOpenProject(proj)}
                  className={`group rounded-lg p-5 cursor-pointer transition-colors border flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-[#161A23] border-blue-500/60'
                      : 'bg-[#11141B] border-white/[0.08] hover:border-white/20 hover:bg-[#141821]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center border bg-[#090B0F] shrink-0"
                        style={{ borderColor: `${proj.iconColor}44` }}
                      >
                        <ProjectIconGlyph
                          iconId={proj.iconId}
                          color={proj.iconColor}
                          customIconUrl={proj.customIconUrl}
                          sizeClass="w-5 h-5"
                        />
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-display text-sm font-semibold text-white truncate">
                          {proj.name}
                        </h2>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
                          <span className="font-mono text-slate-300">{proj.mode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.entities.length} objetos</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.scripts.length} scripts</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setDeleteTarget(proj);
                      }}
                      title="Excluir projeto"
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Atualizado em {proj.updatedAt}
                    </span>
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onOpenProject(proj);
                      }}
                      className="font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                    >
                      Abrir projeto →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal Criar Novo Projeto */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmCreate}
            className="w-full max-w-md rounded-lg bg-[#11141B] border border-white/[0.12] p-6 space-y-5 shadow-2xl"
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-white">Novo Projeto</h2>
              <p className="text-xs text-slate-400">
                Configure o template inicial e o ícone da pasta do seu jogo.
              </p>
            </div>

            <label className="flex flex-col gap-1.5 text-xs text-slate-300">
              Nome do Projeto
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={`Projeto_${projects.length + 1}`}
                className="bg-[#090B0F] border border-white/10 rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-300">Arquitetura da Cena</span>
              <div className="grid grid-cols-2 gap-2">
                {(['3D', '2D'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setNewMode(m)}
                    className={`py-2 px-3 rounded-md border text-xs font-medium transition-colors ${
                      newMode === m
                        ? 'bg-blue-600/20 border-blue-500 text-white'
                        : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    Projeto {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Ícone do Jogo (Padrão ou PNG/Imagem)</span>
                <button
                  type="button"
                  onClick={() => newIconFileRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-sky-300"
                >
                  <ImagePlus className="w-3.5 h-3.5" /> Enviar PNG / Imagem
                </button>
              </div>
              {newCustomIconUrl ? (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-md bg-[#090B0F] border border-blue-500/40">
                  <div className="flex items-center gap-2.5">
                    <img src={newCustomIconUrl} alt="Prévia ícone" className="w-10 h-10 rounded object-cover border border-white/10" />
                    <span className="text-xs text-slate-200">Ícone personalizado pronto (256×256 PNG)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewCustomIconUrl(undefined)}
                    className="text-[11px] text-slate-400 hover:text-red-300"
                  >
                    Remover
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {PROJECT_ICON_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setNewIconId(opt.id);
                        setNewIconColor(opt.defaultColor);
                      }}
                      className={`flex flex-col items-center gap-1 p-2 rounded-md border text-[11px] transition-colors ${
                        newIconId === opt.id
                          ? 'bg-blue-600/20 border-blue-500 text-white'
                          : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <ProjectIconGlyph iconId={opt.id} color={opt.defaultColor} sizeClass="w-5 h-5" />
                      <span className="truncate w-full text-center">{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-md bg-[#161A23] hover:bg-white/10 text-xs font-medium text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
              >
                Criar e Abrir
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Confirmação ao Excluir Projeto */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-lg bg-[#11141B] border border-white/[0.12] p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-base font-semibold text-white">Excluir projeto?</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Você selecionou a pasta <span className="font-semibold text-white">{deleteTarget.name}</span>.
              Deseja realmente remover este projeto? Essa ação não pode ser desfeita.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-md bg-[#161A23] hover:bg-white/10 text-xs font-medium text-slate-300"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  onDeleteProject(deleteTarget.id);
                  if (selectedId === deleteTarget.id) setSelectedId(null);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-md bg-red-600 hover:bg-red-500 text-xs font-medium text-white"
              >
                Excluir Projeto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
