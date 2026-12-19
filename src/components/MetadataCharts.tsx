import { CalendarClock, Disc3, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ExifYearBucket, Id3GenreBucket } from '../utils/metadataFilter';

interface MetadataChartsProps {
  yearData: ExifYearBucket[];
  genreData: Id3GenreBucket[];
  selectedYear: string;
  selectedGenre: string;
  showExif: boolean;
  showId3: boolean;
  onToggleYear: (year: string) => void;
  onToggleGenre: (genre: string) => void;
}

interface CustomTooltipPayloadItem<T> {
  payload?: T;
}

interface CustomTooltipProps<T> {
  active?: boolean;
  payload?: Array<CustomTooltipPayloadItem<T>>;
}

function ExifYearTooltip({ active, payload }: CustomTooltipProps<ExifYearBucket>) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const item = payload[0].payload;
  return (
    <div className="bg-surface border border-line rounded-md px-3 py-2 shadow-sm text-xs max-w-[220px]">
      <div className="font-mono font-semibold text-ink tabular-nums">
        Año {item.year}
      </div>
      <div className="text-ink-muted mt-0.5">
        <span className="font-mono font-semibold text-accent tabular-nums">
          {item.count}
        </span>{' '}
        {item.count === 1 ? 'foto EXIF' : 'fotos EXIF'}
      </div>
      {item.makesSummary && (
        <div className="text-[11px] text-ink-subtle mt-1 truncate">
          Cámaras: {item.makesSummary}
        </div>
      )}
    </div>
  );
}

function Id3GenreTooltip({ active, payload }: CustomTooltipProps<Id3GenreBucket>) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const item = payload[0].payload;
  return (
    <div className="bg-surface border border-line rounded-md px-3 py-2 shadow-sm text-xs max-w-[230px]">
      <div className="font-semibold text-ink truncate">{item.genre}</div>
      <div className="text-ink-muted mt-0.5">
        <span className="font-mono font-semibold text-ok tabular-nums">
          {item.count}
        </span>{' '}
        {item.count === 1 ? 'pista ID3' : 'pistas ID3'}
      </div>
      {item.artistsSummary && (
        <div className="text-[11px] text-ink-subtle mt-1 truncate">
          Artistas: {item.artistsSummary}
        </div>
      )}
    </div>
  );
}

function formatAxisGenre(label: string): string {
  return label.length > 18 ? `${label.slice(0, 17)}…` : label;
}

export function MetadataCharts({
  yearData,
  genreData,
  selectedYear,
  selectedGenre,
  showExif,
  showId3,
  onToggleYear,
  onToggleGenre,
}: MetadataChartsProps) {
  if (!showExif && !showId3) return null;

  const totalExifPhotos = yearData.reduce((sum, b) => sum + b.count, 0);
  const totalId3Tracks = genreData.reduce((sum, b) => sum + b.count, 0);

  return (
    <div
      aria-label="Gráficos de distribución de metadatos EXIF e ID3"
      className={`grid grid-cols-1 gap-4 ${
        showExif && showId3 ? 'xl:grid-cols-2' : ''
      }`}
    >
      {showExif && (
        <div
          data-testid="chart-exif-years"
          className="bg-surface-hover border border-line rounded-md p-3.5 flex flex-col gap-2.5 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <CalendarClock className="w-3.5 h-3.5 text-accent shrink-0" />
              <h4 className="text-xs font-semibold text-ink truncate">
                Fotos por año de toma (EXIF)
              </h4>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedYear ? (
                <button
                  type="button"
                  onClick={() => onToggleYear(selectedYear)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-accent-soft text-accent rounded hover:opacity-90 cursor-pointer font-mono tabular-nums"
                >
                  Año {selectedYear}
                  <X className="w-3 h-3" />
                </button>
              ) : (
                <span className="text-[11px] text-ink-subtle font-mono tabular-nums">
                  {totalExifPhotos} {totalExifPhotos === 1 ? 'foto' : 'fotos'} · clic para filtrar
                </span>
              )}
            </div>
          </div>

          {yearData.length === 0 ? (
            <div className="h-[185px] flex items-center justify-center text-xs text-ink-subtle text-center px-4 border border-dashed border-line rounded">
              No hay fotos con fecha de captura EXIF para los filtros actuales.
            </div>
          ) : (
            <div className="w-full h-[185px] min-w-0">
              <ResponsiveContainer width="100%" height={185} minWidth={0}>
                <BarChart
                  data={yearData}
                  margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
                >
                  <CartesianGrid
                    stroke="var(--ui-line)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="year"
                    axisLine={{ stroke: 'var(--ui-line)' }}
                    tickLine={false}
                    tick={{
                      fill: 'var(--ui-ink-subtle)',
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <YAxis
                    allowDecimals={false}
                    width={36}
                    axisLine={false}
                    tickLine={false}
                    tick={{
                      fill: 'var(--ui-ink-subtle)',
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--ui-surface-subtle)', opacity: 0.6 }}
                    content={<ExifYearTooltip />}
                  />
                  <Bar
                    dataKey="count"
                    name="Fotos"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive={false}
                    cursor="pointer"
                    onClick={(_data, index) => {
                      const bucket = yearData[index];
                      if (bucket) onToggleYear(bucket.year);
                    }}
                  >
                    {yearData.map((entry) => {
                      const isSelected = selectedYear === entry.year;
                      const dimmed = Boolean(selectedYear) && !isSelected;
                      return (
                        <Cell
                          key={entry.year}
                          fill="var(--ui-accent)"
                          fillOpacity={dimmed ? 0.32 : 1}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {showId3 && (
        <div
          data-testid="chart-id3-genres"
          className="bg-surface-hover border border-line rounded-md p-3.5 flex flex-col gap-2.5 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Disc3 className="w-3.5 h-3.5 text-ok shrink-0" />
              <h4 className="text-xs font-semibold text-ink truncate">
                Pistas por género musical (ID3)
              </h4>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedGenre ? (
                <button
                  type="button"
                  onClick={() => onToggleGenre(selectedGenre)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-ok-soft text-ok rounded hover:opacity-90 cursor-pointer"
                >
                  {selectedGenre}
                  <X className="w-3 h-3" />
                </button>
              ) : (
                <span className="text-[11px] text-ink-subtle font-mono tabular-nums">
                  {totalId3Tracks} {totalId3Tracks === 1 ? 'pista' : 'pistas'} · clic para filtrar
                </span>
              )}
            </div>
          </div>

          {genreData.length === 0 ? (
            <div className="h-[185px] flex items-center justify-center text-xs text-ink-subtle text-center px-4 border border-dashed border-line rounded">
              No hay archivos de audio con etiquetas ID3 para los filtros actuales.
            </div>
          ) : (
            <div className="w-full h-[185px] min-w-0">
              <ResponsiveContainer width="100%" height={185} minWidth={0}>
                <BarChart
                  data={genreData}
                  layout="vertical"
                  margin={{ top: 6, right: 16, left: 4, bottom: 2 }}
                >
                  <CartesianGrid
                    stroke="var(--ui-line)"
                    strokeDasharray="3 3"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={{ stroke: 'var(--ui-line)' }}
                    tickLine={false}
                    tick={{
                      fill: 'var(--ui-ink-subtle)',
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <YAxis
                    type="category"
                    dataKey="genre"
                    width={128}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatAxisGenre}
                    tick={{
                      fill: 'var(--ui-ink-muted)',
                      fontSize: 11,
                    }}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--ui-surface-subtle)', opacity: 0.6 }}
                    content={<Id3GenreTooltip />}
                  />
                  <Bar
                    dataKey="count"
                    name="Pistas"
                    radius={[0, 4, 4, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                    cursor="pointer"
                    onClick={(_data, index) => {
                      const bucket = genreData[index];
                      if (bucket) onToggleGenre(bucket.genre);
                    }}
                  >
                    {genreData.map((entry) => {
                      const isSelected =
                        selectedGenre.toLowerCase() ===
                        entry.genre.toLowerCase();
                      const dimmed = Boolean(selectedGenre) && !isSelected;
                      return (
                        <Cell
                          key={entry.genre}
                          fill="var(--ui-ok)"
                          fillOpacity={dimmed ? 0.32 : 1}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
