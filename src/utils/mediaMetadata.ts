import type { MediaMetadata } from '../types';

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length);
  let out = '';
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 2 > view.byteLength) return 0;
  return view.getUint16(offset, littleEndian);
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 4 > view.byteLength) return 0;
  return view.getUint32(offset, littleEndian);
}

function readUint24BigEndian(bytes: Uint8Array, offset: number): number {
  if (offset + 3 > bytes.length) return 0;
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function readExifString(
  bytes: Uint8Array,
  tiffStart: number,
  valueOffset: number,
  count: number
): string {
  if (count <= 4) {
    return readAscii(bytes, valueOffset, count);
  }
  const abs = tiffStart + valueOffset;
  if (abs < 0 || abs >= bytes.length) return '';
  return readAscii(bytes, abs, Math.min(count, 128));
}

function parseIfd(
  bytes: Uint8Array,
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  meta: MediaMetadata
): number | null {
  const absIfd = tiffStart + ifdOffset;
  if (absIfd + 2 > bytes.length) return null;
  const entryCount = readUint16(view, absIfd, littleEndian);
  let exifIfdOffset: number | null = null;

  for (let i = 0; i < entryCount; i++) {
    const entryPos = absIfd + 2 + i * 12;
    if (entryPos + 12 > bytes.length) break;

    const tag = readUint16(view, entryPos, littleEndian);
    const type = readUint16(view, entryPos + 2, littleEndian);
    const count = readUint32(view, entryPos + 4, littleEndian);
    const valOffsetField = entryPos + 8;

    if (tag === 0x010f && type === 2) {
      const val =
        count <= 4
          ? readAscii(bytes, valOffsetField, count)
          : readExifString(bytes, tiffStart, readUint32(view, valOffsetField, littleEndian), count);
      if (val) meta.cameraMake = val;
    } else if (tag === 0x0110 && type === 2) {
      const val =
        count <= 4
          ? readAscii(bytes, valOffsetField, count)
          : readExifString(bytes, tiffStart, readUint32(view, valOffsetField, littleEndian), count);
      if (val) meta.cameraModel = val;
    } else if ((tag === 0x9003 || tag === 0x0132) && type === 2) {
      const val = readExifString(bytes, tiffStart, readUint32(view, valOffsetField, littleEndian), count);
      if (val && (!meta.dateTaken || tag === 0x9003)) {
        const match = val.match(/^(\d{4}):(\d{2}):(\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
        meta.dateTaken = match ? `${match[1]}-${match[2]}-${match[3]}${match[4] ? ` ${match[4]}` : ''}` : val;
      }
    } else if (tag === 0x8769) {
      exifIfdOffset = readUint32(view, valOffsetField, littleEndian);
    }
  }

  return exifIfdOffset;
}

/**
 * Pure binary parser for JPEG EXIF APP1 metadata (camera make, model, date taken).
 */
export function extractJpegExif(bytes: Uint8Array): MediaMetadata | undefined {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return undefined;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    offset += 2;

    if (marker === 0xda || marker === 0xd9) break;
    const segmentLength = readUint16(view, offset, false);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    if (marker === 0xe1 && segmentLength > 10) {
      const header = readAscii(bytes, offset + 2, 4);
      if (header === 'Exif' && bytes[offset + 6] === 0 && bytes[offset + 7] === 0) {
        const tiffStart = offset + 8;
        const endianMark = readAscii(bytes, tiffStart, 2);
        const littleEndian = endianMark === 'II';
        if (!littleEndian && endianMark !== 'MM') return undefined;

        const firstIfdOffset = readUint32(view, tiffStart + 4, littleEndian);
        const meta: MediaMetadata = {};
        const exifSubIfd = parseIfd(bytes, view, tiffStart, firstIfdOffset, littleEndian, meta);
        if (exifSubIfd !== null) {
          parseIfd(bytes, view, tiffStart, exifSubIfd, littleEndian, meta);
        }

        if (meta.cameraMake || meta.cameraModel || meta.dateTaken) {
          return meta;
        }
        return undefined;
      }
    }

    offset += segmentLength;
  }

  return undefined;
}

function decodeId3Text(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 1) {
      // UTF-16 with BOM
      if (payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(payload.slice(2)).replace(/\0/g, '').trim();
      }
      if (payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(payload.slice(2)).replace(/\0/g, '').trim();
      }
      return new TextDecoder('utf-16le').decode(payload).replace(/\0/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(payload).replace(/\0/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(payload).replace(/\0/g, '').trim();
    }
  } catch {
    // fallback to Latin-1 style decoding
  }
  let out = '';
  for (let i = 0; i < payload.length; i++) {
    if (payload[i] !== 0) out += String.fromCharCode(payload[i]);
  }
  return out.trim();
}

function readSynchsafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

const ID3V1_GENRES = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop',
  'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae',
  'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks',
  'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk',
  'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game',
  'Sound Clip', 'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk', 'Space',
  'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic',
  'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance',
  'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap',
  'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic',
  'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz',
  'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock', 'Folk', 'Folk-Rock',
  'National Folk', 'Swing', 'Fast Fusion', 'Bebop', 'Latin', 'Revival', 'Celtic',
  'Bluegrass', 'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock',
  'Symphonic Rock', 'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic',
  'Humour', 'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony',
  'Booty Bass', 'Primus', 'Porn Groove', 'Satire', 'Slow Jam', 'Club', 'Tango',
  'Samba', 'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle',
  'Duet', 'Punk Rock', 'Drum Solo', 'A cappella', 'Euro-House', 'Dance Hall',
];

function normalizeId3Genre(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parensMatch = trimmed.match(/^\((\d{1,3})\)(.*)$/);
  if (parensMatch) {
    const idx = Number.parseInt(parensMatch[1], 10);
    const trailing = parensMatch[2].trim();
    if (trailing) return trailing;
    return ID3V1_GENRES[idx] ?? '';
  }
  if (/^\d{1,3}$/.test(trimmed)) {
    const idx = Number.parseInt(trimmed, 10);
    return ID3V1_GENRES[idx] ?? '';
  }
  return trimmed;
}

/**
 * Pure binary parser for MP3 ID3v2 (v2.2 / v2.3 / v2.4) and ID3v1 tags.
 */
export function extractMp3Id3(headBytes: Uint8Array, tailBytes?: Uint8Array): MediaMetadata | undefined {
  const meta: MediaMetadata = {};

  if (headBytes.length >= 10 && readAscii(headBytes, 0, 3) === 'ID3') {
    const version = headBytes[3];
    const flags = headBytes[5];
    const tagSize = readSynchsafeInt(headBytes, 6);
    const limit = Math.min(headBytes.length, 10 + tagSize);
    const view = new DataView(headBytes.buffer, headBytes.byteOffset, headBytes.byteLength);
    let offset = 10;

    // Skip ID3v2.3/2.4 extended header if bit 6 is set
    if (version >= 3 && (flags & 0x40) !== 0 && offset + 4 <= limit) {
      const extSize =
        version === 4 ? readSynchsafeInt(headBytes, offset) : readUint32(view, offset, false) + 4;
      if (extSize > 0 && offset + extSize <= limit) {
        offset += extSize;
      }
    }

    if (version === 2) {
      // ID3v2.2 uses 3-char frame IDs and 3-byte sizes
      while (offset + 6 <= limit) {
        const frameId = readAscii(headBytes, offset, 3);
        if (!/^[A-Z0-9]{3}$/.test(frameId)) break;
        const frameSize = readUint24BigEndian(headBytes, offset + 3);
        if (frameSize <= 0 || offset + 6 + frameSize > headBytes.length) break;
        const frameData = headBytes.slice(offset + 6, offset + 6 + frameSize);

        if (frameId === 'TT2') meta.title = decodeId3Text(frameData);
        else if (frameId === 'TP1') meta.artist = decodeId3Text(frameData);
        else if (frameId === 'TAL') meta.album = decodeId3Text(frameData);
        else if (frameId === 'TCO') {
          const g = normalizeId3Genre(decodeId3Text(frameData));
          if (g) meta.genre = g;
        } else if (frameId === 'TYE') {
          const y = decodeId3Text(frameData).match(/\d{4}/);
          if (y) meta.year = y[0];
        }
        offset += 6 + frameSize;
      }
    } else {
      // ID3v2.3 / ID3v2.4
      while (offset + 10 <= limit) {
        const frameId = readAscii(headBytes, offset, 4);
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

        let frameSize =
          version === 4
            ? readSynchsafeInt(headBytes, offset + 4)
            : readUint32(view, offset + 4, false);

        // Some non-compliant v2.4 writers store plain uint32 instead of synchsafe
        if (version === 4 && offset + 10 + frameSize > headBytes.length) {
          const plainSize = readUint32(view, offset + 4, false);
          if (plainSize > 0 && offset + 10 + plainSize <= headBytes.length) {
            frameSize = plainSize;
          }
        }

        if (frameSize <= 0 || offset + 10 + frameSize > headBytes.length) break;
        const frameData = headBytes.slice(offset + 10, offset + 10 + frameSize);

        if (frameId === 'TIT2') meta.title = decodeId3Text(frameData);
        else if (frameId === 'TPE1') meta.artist = decodeId3Text(frameData);
        else if (frameId === 'TALB') meta.album = decodeId3Text(frameData);
        else if (frameId === 'TCON') {
          const g = normalizeId3Genre(decodeId3Text(frameData));
          if (g) meta.genre = g;
        } else if (frameId === 'TDRC' || frameId === 'TYER' || frameId === 'TDOR') {
          const y = decodeId3Text(frameData).match(/\d{4}/);
          if (y && (!meta.year || frameId === 'TDRC')) meta.year = y[0];
        }

        offset += 10 + frameSize;
      }
    }
  }

  // ID3v1 fallback from tail 128 bytes
  if (tailBytes && tailBytes.length >= 128) {
    const start = tailBytes.length - 128;
    if (readAscii(tailBytes, start, 3) === 'TAG') {
      if (!meta.title) meta.title = readAscii(tailBytes, start + 3, 30);
      if (!meta.artist) meta.artist = readAscii(tailBytes, start + 33, 30);
      if (!meta.album) meta.album = readAscii(tailBytes, start + 63, 30);
      if (!meta.year) {
        const yr = readAscii(tailBytes, start + 93, 4);
        if (/^\d{4}$/.test(yr)) meta.year = yr;
      }
      if (!meta.genre) {
        const genreByte = tailBytes[start + 127];
        if (genreByte < ID3V1_GENRES.length) {
          meta.genre = ID3V1_GENRES[genreByte];
        }
      }
    }
  }

  if (meta.title || meta.artist || meta.album || meta.year || meta.genre) {
    return meta;
  }
  return undefined;
}

/**
 * Pure binary parser for FLAC Vorbis Comments (METADATA_BLOCK_VORBIS_COMMENT = type 4).
 */
export function extractFlacVorbisTags(bytes: Uint8Array): MediaMetadata | undefined {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'fLaC') {
    return undefined;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 4;

  while (offset + 4 <= bytes.length) {
    const headerByte = bytes[offset];
    const isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const blockLen = readUint24BigEndian(bytes, offset + 1);
    offset += 4;

    if (offset + blockLen > bytes.length) break;

    if (blockType === 4 && blockLen >= 8) {
      const meta: MediaMetadata = {};
      let pos = offset;
      const vendorLen = readUint32(view, pos, true);
      pos += 4 + vendorLen;
      if (pos + 4 <= offset + blockLen) {
        const commentCount = readUint32(view, pos, true);
        pos += 4;
        const decoder = new TextDecoder('utf-8');
        for (let i = 0; i < Math.min(commentCount, 64) && pos + 4 <= offset + blockLen; i++) {
          const entryLen = readUint32(view, pos, true);
          pos += 4;
          if (entryLen <= 0 || pos + entryLen > offset + blockLen) break;
          const entry = decoder.decode(bytes.slice(pos, pos + entryLen));
          pos += entryLen;
          const eq = entry.indexOf('=');
          if (eq <= 0) continue;
          const key = entry.slice(0, eq).toUpperCase();
          const val = entry.slice(eq + 1).trim();
          if (!val) continue;
          if (key === 'TITLE' && !meta.title) meta.title = val;
          else if (key === 'ARTIST' && !meta.artist) meta.artist = val;
          else if (key === 'ALBUM' && !meta.album) meta.album = val;
          else if (key === 'GENRE' && !meta.genre) meta.genre = val;
          else if ((key === 'DATE' || key === 'YEAR') && !meta.year) {
            const y = val.match(/\d{4}/);
            if (y) meta.year = y[0];
          }
        }
      }
      if (meta.title || meta.artist || meta.album || meta.year || meta.genre) {
        return meta;
      }
      return undefined;
    }

    offset += blockLen;
    if (isLast) break;
  }

  return undefined;
}

/**
 * Pure parser for MP4/M4A iTunes metadata atoms (©nam, ©ART, ©alb, ©day, ©gen).
 */
export function extractMp4AudioTags(bytes: Uint8Array): MediaMetadata | undefined {
  if (bytes.length < 24) return undefined;
  const meta: MediaMetadata = {};
  const text = new TextDecoder('latin1').decode(bytes);
  const readAtom = (atomTag: string): string | undefined => {
    const idx = text.indexOf(atomTag);
    if (idx < 0 || idx + 16 >= bytes.length) return undefined;
    const dataIdx = text.indexOf('data', idx + 4);
    if (dataIdx < 0 || dataIdx - idx > 40 || dataIdx + 12 >= bytes.length) return undefined;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const atomSize = readUint32(view, dataIdx - 4, false);
    const payloadStart = dataIdx + 12;
    const payloadEnd = Math.min(bytes.length, dataIdx - 4 + atomSize);
    if (payloadEnd <= payloadStart || atomSize > 2048) return undefined;
    return new TextDecoder('utf-8').decode(bytes.slice(payloadStart, payloadEnd)).replace(/\0/g, '').trim();
  };

  meta.title = readAtom('\xa9nam');
  meta.artist = readAtom('\xa9ART');
  meta.album = readAtom('\xa9alb');
  meta.genre = readAtom('\xa9gen');
  const day = readAtom('\xa9day');
  if (day) {
    const y = day.match(/\d{4}/);
    if (y) meta.year = y[0];
  }

  if (meta.title || meta.artist || meta.album || meta.year || meta.genre) {
    return meta;
  }
  return undefined;
}

/**
 * Pure PDF text snippet extractor (reads Info title/subject + readable uncompressed text runs
 * inside BT..ET or literal strings without loading heavy external PDF workers).
 */
export function extractPdfTextSnippet(bytes: Uint8Array, maxChars = 420): string | undefined {
  if (bytes.length < 16) return undefined;
  const raw = new TextDecoder('latin1').decode(bytes);
  if (!raw.startsWith('%PDF-')) return undefined;

  const chunks: string[] = [];

  // 1. Metadata fields (/Title, /Subject, /Author)
  const titleMatch = raw.match(/\/Title\s*\(([^()]{2,140})\)/);
  if (titleMatch) chunks.push(titleMatch[1].replace(/\\([()\\])/g, '$1').trim());

  const subjectMatch = raw.match(/\/Subject\s*\(([^()]{2,160})\)/);
  if (subjectMatch) chunks.push(subjectMatch[1].replace(/\\([()\\])/g, '$1').trim());

  // 2. Literal text strings in TJ / Tj operators inside content streams
  const tjMatches = raw.match(/\(([^()\\]{3,160}|(?:[^()\\]|\\.)+)\)\s*Tj/g);
  if (tjMatches) {
    for (const m of tjMatches.slice(0, 40)) {
      const inner = m
        .replace(/\)\s*Tj$/, '')
        .slice(1)
        .replace(/\\n/g, ' ')
        .replace(/\\([()\\])/g, '$1')
        .replace(/[^\x20-\x7eÁÉÍÓÚáéíóúÑñÜü¿¡.,:;€$%/-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (inner.length >= 2 && /[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]/.test(inner)) {
        chunks.push(inner);
      }
    }
  }

  // 3. Array TJ runs: [(foo) -12 (bar)] TJ
  const tjArrayMatches = raw.match(/\[([^\]]{4,320})\]\s*TJ/g);
  if (tjArrayMatches) {
    for (const arr of tjArrayMatches.slice(0, 25)) {
      const parts: string[] = [];
      const re = /\(([^()]{1,120})\)/g;
      let hit: RegExpExecArray | null;
      while ((hit = re.exec(arr)) !== null) {
        parts.push(hit[1].replace(/\\([()\\])/g, '$1'));
      }
      const joined = parts
        .join('')
        .replace(/[^\x20-\x7eÁÉÍÓÚáéíóúÑñÜü¿¡.,:;€$%/-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (joined.length >= 3 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(joined)) {
        chunks.push(joined);
      }
    }
  }

  const combined = Array.from(new Set(chunks))
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!combined) return undefined;
  return combined.length > maxChars ? `${combined.slice(0, maxChars - 1)}…` : combined;
}
