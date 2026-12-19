import { useState } from 'react';
import {
  BarChart3,
  Camera,
  Music,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ExifYearBucket,
  Id3GenreBucket,
  MetadataFacets,
  MetadataFilterCriteria,
  MetadataScope,
} from '../utils/metadataFilter';
import {
  DEFAULT_METADATA_FILTER,
  getActiveMetadataFilterCount,
} from '../utils/metadataFilter';
import { MetadataCharts } from './MetadataCharts';

interface MetadataFilterPanelProps {
  criteria: MetadataFilterCriteria;
  facets: MetadataFacets;
  yearDistribution: ExifYearBucket[];
  genreDistribution: Id3GenreBucket[];
  matchedCount: number;
  onChange: (next: MetadataFilterCriteria) => void;
  onClose: () => void;
}

const SCOPE_OPTIONS: Array<{ id: MetadataScope; label: string }> = [
  { id: 'all_with_meta', label: 'Todos con metadatos' },
  { id: 'exif', label: 'Solo EXIF' },
  { id: 'id3', label: 'Solo ID3' },
];

export function MetadataFilterPanel({
  criteria,
  facets,
  yearDistribution,
  genreDistribution,
  matchedCount,
  onChange,
  onClose,
}: MetadataFilterPanelProps) {
  const [showCharts, setShowCharts] = useState(true);
  const activeCount = getActiveMetadataFilterCount(criteria);
  const showExif = criteria.scope === 'all_with_meta' || criteria.scope === 'exif';
  const showId3 = criteria.scope === 'all_with_meta' || criteria.scope === 'id3';

  const totalInScope =
    criteria.scope === 'exif'
      ? facets.totalWithExif
      : criteria.scope === 'id3'
        ? facets.totalWithId3
        : facets.totalWithAny;

  const handleScopeChange = (nextScope: MetadataScope) => {
    const next: MetadataFilterCriteria = { ...criteria, scope: nextScope };
    if (nextScope === 'exif') {
      next.artist = '';
      next.album = '';
      next.genre = '';
    } else if (nextScope === 'id3') {
      next.cameraMake = '';
      next.cameraModel = '';
      next.dateFrom = '';
      next.dateTo = '';
    }
    onChange(next);
  };

  return (
    <section
      aria-label="Panel de filtros por metadatos EXIF e ID3"
      className="bg-surface border border-line rounded-lg p-4 flex flex-col gap-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-line">
        <div className="flex items-start gap-2.5 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink">
              Filtro estricto por metadatos EXIF e ID3
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Busca únicamente en etiquetas técnicas extraídas (ignora nombre, carpeta, notas y fecha de modificación).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCharts((prev) => !prev)}
            aria-pressed={showCharts}
            className={`h-8 px-2.5 text-xs font-medium rounded-md flex items-center gap-1.5 border transition-colors cursor-pointer ${
              showCharts
                ? 'bg-accent-soft border-accent/30 text-accent'
                : 'bg-surface border-line text-ink-muted hover:text-ink'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Gráficos
          </button>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_METADATA_FILTER })}
              className="h-8 px-2.5 text-xs font-medium text-accent hover:bg-accent-soft rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpiar
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel EXIF e ID3"
            className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-hover rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scope segmented buttons + strict query input */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 bg-surface-subtle p-1 rounded-md border border-line shrink-0"
          role="group"
          aria-label="Tipo de metadatos"
        >
          {SCOPE_OPTIONS.map((opt) => {
            const isActive = criteria.scope === opt.id;
            const count =
              opt.id === 'exif'
                ? facets.totalWithExif
                : opt.id === 'id3'
                  ? facets.totalWithId3
                  : facets.totalWithAny;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleScopeChange(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}{' '}
                <span className="font-mono text-[11px] tabular-nums opacity-70">
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="meta-strict-query" className="sr-only">
            Buscar estrictamente en metadatos EXIF e ID3
          </label>
          <input
            id="meta-strict-query"
            type="search"
            value={criteria.query}
            onChange={(e) => onChange({ ...criteria, query: e.target.value })}
            placeholder={
              criteria.scope === 'exif'
                ? 'Buscar solo en marca, modelo o fecha EXIF…'
                : criteria.scope === 'id3'
                  ? 'Buscar solo en título, artista, álbum, género o año ID3…'
                  : 'Buscar solo en etiquetas EXIF o ID3 extraídas…'
            }
            className="w-full h-9 pl-9 pr-3 bg-surface border border-line rounded-md text-xs text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Filter field groups */}
      <div
        className={`grid grid-cols-1 gap-4 ${
          showExif && showId3 ? 'xl:grid-cols-2' : ''
        }`}
      >
        {showExif && (
          <div className="bg-surface-hover border border-line rounded-md p-3.5 flex flex-col gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Camera className="w-3.5 h-3.5 text-accent" />
              <span>EXIF (Cámara y captura)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="meta-camera-make"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Marca de cámara
                </label>
                <select
                  id="meta-camera-make"
                  value={criteria.cameraMake}
                  onChange={(e) =>
                    onChange({
                      ...criteria,
                      cameraMake: e.target.value,
                      cameraModel: '',
                    })
                  }
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                >
                  <option value="">Todas las marcas</option>
                  {facets.cameraMakes.map((make) => (
                    <option key={make} value={make}>
                      {make}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="meta-camera-model"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Modelo
                </label>
                <select
                  id="meta-camera-model"
                  value={criteria.cameraModel}
                  onChange={(e) =>
                    onChange({ ...criteria, cameraModel: e.target.value })
                  }
                  disabled={facets.cameraModels.length === 0}
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="">Todos los modelos</option>
                  {facets.cameraModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="meta-date-from"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Captura desde
                </label>
                <input
                  id="meta-date-from"
                  type="date"
                  value={criteria.dateFrom}
                  onChange={(e) =>
                    onChange({ ...criteria, dateFrom: e.target.value })
                  }
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent font-mono tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="meta-date-to"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Captura hasta
                </label>
                <input
                  id="meta-date-to"
                  type="date"
                  value={criteria.dateTo}
                  onChange={(e) =>
                    onChange({ ...criteria, dateTo: e.target.value })
                  }
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent font-mono tabular-nums"
                />
              </div>
            </div>
          </div>
        )}

        {showId3 && (
          <div className="bg-surface-hover border border-line rounded-md p-3.5 flex flex-col gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Music className="w-3.5 h-3.5 text-accent" />
              <span>ID3 (Audio y música)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="meta-id3-artist"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Artista
                </label>
                <select
                  id="meta-id3-artist"
                  value={criteria.artist}
                  onChange={(e) =>
                    onChange({
                      ...criteria,
                      artist: e.target.value,
                      album: '',
                    })
                  }
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                >
                  <option value="">Todos los artistas</option>
                  {facets.artists.map((artist) => (
                    <option key={artist} value={artist}>
                      {artist}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="meta-id3-album"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Álbum
                </label>
                <select
                  id="meta-id3-album"
                  value={criteria.album}
                  onChange={(e) =>
                    onChange({ ...criteria, album: e.target.value })
                  }
                  disabled={facets.albums.length === 0}
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="">Todos los álbumes</option>
                  {facets.albums.map((album) => (
                    <option key={album} value={album}>
                      {album}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="meta-id3-genre"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  Género
                </label>
                <select
                  id="meta-id3-genre"
                  value={criteria.genre}
                  onChange={(e) =>
                    onChange({ ...criteria, genre: e.target.value })
                  }
                  disabled={facets.genres.length === 0}
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="">Todos los géneros</option>
                  {facets.genres.map((genre) => (
                    <option key={genre} value={genre}>
                      {genre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="meta-year"
                  className="block text-[11px] font-medium text-ink-muted mb-1"
                >
                  {criteria.scope === 'id3' ? 'Año (ID3)' : 'Año extraído (EXIF / ID3)'}
                </label>
                <select
                  id="meta-year"
                  value={criteria.year}
                  onChange={(e) =>
                    onChange({ ...criteria, year: e.target.value })
                  }
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent font-mono tabular-nums"
                >
                  <option value="">Todos los años</option>
                  {facets.years.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Recharts visualizations */}
      {showCharts && (
        <MetadataCharts
          yearData={yearDistribution}
          genreData={genreDistribution}
          selectedYear={criteria.year}
          selectedGenre={criteria.genre}
          showExif={showExif}
          showId3={showId3}
          onToggleYear={(year) =>
            onChange({
              ...criteria,
              year: criteria.year === year ? '' : year,
            })
          }
          onToggleGenre={(genre) =>
            onChange({
              ...criteria,
              genre:
                criteria.genre.toLowerCase() === genre.toLowerCase()
                  ? ''
                  : genre,
            })
          }
        />
      )}

      {/* Live summary footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted pt-1">
        <span>
          Mostrando{' '}
          <strong className="text-ink font-mono tabular-nums">{matchedCount}</strong>{' '}
          de{' '}
          <strong className="text-ink font-mono tabular-nums">{totalInScope}</strong>{' '}
          {totalInScope === 1
            ? 'archivo con metadatos extraídos'
            : 'archivos con metadatos extraídos'}
          .
        </span>
        {totalInScope === 0 && (
          <span className="text-warn font-medium">
            Conecta o suelta fotos JPEG o audios MP3 para extraer etiquetas EXIF/ID3.
          </span>
        )}
      </div>
    </section>
  );
}
