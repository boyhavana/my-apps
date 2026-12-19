import { useState } from 'react';
import {
  FileArchive,
  FileCode2,
  FileText,
  Film,
  HardDriveDownload,
  Image as ImageIcon,
  Music,
  File as FileIcon,
} from 'lucide-react';
import type { FileCategory, WorkspaceFile } from '../types';

interface FileMediaThumbProps {
  file: WorkspaceFile;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const ICON_MAP: Record<FileCategory, typeof ImageIcon> = {
  Imágenes: ImageIcon,
  Videos: Film,
  Audio: Music,
  Documentos: FileText,
  Código: FileCode2,
  Instaladores: HardDriveDownload,
  Comprimidos: FileArchive,
  Otros: FileIcon,
};

const BG_MAP: Record<FileCategory, string> = {
  Imágenes: 'bg-accent-soft text-accent',
  Videos: 'bg-surface-subtle text-ink-muted',
  Audio: 'bg-ok-soft text-ok',
  Documentos: 'bg-warn-soft text-warn',
  Código: 'bg-surface-subtle text-ink-muted',
  Instaladores: 'bg-accent-soft text-accent',
  Comprimidos: 'bg-surface-subtle text-ink-subtle',
  Otros: 'bg-surface-subtle text-ink-subtle',
};

export function FileMediaThumb({ file, size = 'sm', className = '' }: FileMediaThumbProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const Icon = ICON_MAP[file.category] ?? FileIcon;

  const sizeClass =
    size === 'lg'
      ? 'w-full h-44 rounded-lg'
      : size === 'md'
        ? 'w-full aspect-[4/3] rounded-md'
        : 'w-9 h-9 rounded-md shrink-0';

  const iconClass = size === 'lg' ? 'w-10 h-10' : size === 'md' ? 'w-8 h-8' : 'w-4 h-4';

  if (file.thumbnailUrl && !imgFailed) {
    return (
      <div className={`${sizeClass} overflow-hidden bg-surface-subtle relative ${className}`}>
        <img
          src={file.thumbnailUrl}
          alt={`Vista previa de ${file.name}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} ${BG_MAP[file.category]} flex flex-col items-center justify-center gap-1 ${className}`}
      aria-hidden="true"
    >
      <Icon className={iconClass} strokeWidth={1.75} />
      {size !== 'sm' && (
        <span className="font-mono text-[11px] font-medium uppercase tracking-wide opacity-80">
          {file.extension || 'archivo'}
        </span>
      )}
    </div>
  );
}
