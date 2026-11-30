// What a page in an HTML preview may hand the studio to open or to download, and how the studio names it.

// The most a page may hand the studio at once, to open in a tab or to download.
export const PAGE_CONTENT_MAX_BYTES = 25 * 1024 * 1024;
export const PAGE_CONTENT_MAX_LABEL = `${PAGE_CONTENT_MAX_BYTES / (1024 * 1024)} MB`;

// What `window.open` in a previewed page does with an address:
// - `content`: a `blob:` or `data:` address, whose bytes the page holds;
// - `link`: a web, `mailto:` or `tel:` address, or one with no scheme, which the studio follows as a click on a link;
// - `none`: no address, `about:blank`, a `javascript:` address or any other scheme, which opens nothing.
export type PageWindowKind = 'content' | 'link' | 'none';

// What a URL parser takes out of an address: tabs and newlines anywhere, and control characters or spaces
// at either end.
const CONTROL_CHARACTERS = /[\t\n\r]/g;
const EDGE_CONTROLS = /^[\u0000- ]+|[\u0000- ]+$/g;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const CONTENT_SCHEMES = new Set(['blob', 'data']);
const LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

const MIME_EXTENSIONS: Readonly<Record<string, string>> = Object.freeze({
    'text/html': 'html',
    'application/xhtml+xml': 'html',
    'text/plain': 'txt',
    'text/markdown': 'md',
    'text/csv': 'csv',
    'text/tab-separated-values': 'tsv',
    'text/css': 'css',
    'text/javascript': 'js',
    'application/javascript': 'js',
    'application/json': 'json',
    'text/xml': 'xml',
    'application/xml': 'xml',
    'text/yaml': 'yaml',
    'application/yaml': 'yaml',
    'application/x-yaml': 'yaml',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/gzip': 'gz',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'image/svg+xml': 'svg',
    'image/png': 'png',
    'image/apng': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/tiff': 'tiff',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'font/woff2': 'woff2',
    'font/woff': 'woff',
    'font/ttf': 'ttf',
    'font/otf': 'otf',
});

// Kinds of a type told by its suffix or its top-level type, for types the list above doesn't name.
// An extension is never taken from a type's own name, which the page chooses.
const MIME_KIND_EXTENSIONS: ReadonlyArray<{ readonly pattern: RegExp; readonly extension: string }> = [
    { pattern: /^[a-z]+\/[^/]+\+json$/, extension: 'json' },
    { pattern: /^[a-z]+\/[^/]+\+xml$/, extension: 'xml' },
    { pattern: /^text\//, extension: 'txt' },
];

const DOWNLOAD_NAME = 'download';
const DOWNLOAD_NAME_MAX_LENGTH = 200;
// Control characters, and the marks that turn text around, which can make `evil‮txt.exe` read as `evilexe.txt`.
const HIDDEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;
const WINDOWS_REFUSED_CHARACTERS = /[<>:"|?*]/g;
const LEADING_DOTS = /^[\s.]+/;
const TRAILING_DOTS = /[\s.]+$/;
const DEVICE_NAMES = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

export function pageWindowKind(address: string): PageWindowKind {
    const cleaned = cleanAddress(address);

    if (cleaned === '') {
        return 'none';
    }

    const scheme = SCHEME.exec(cleaned)?.[1]?.toLowerCase();

    if (scheme == null) {
        return 'link';
    }

    if (CONTENT_SCHEMES.has(scheme)) {
        return 'content';
    }

    return LINK_SCHEMES.has(scheme) ? 'link' : 'none';
}

// A `blob:` or `data:` address, whose content the page itself holds.
export function isContentAddress(address: string): boolean {
    const scheme = SCHEME.exec(cleanAddress(address))?.[1]?.toLowerCase();

    return scheme != null && CONTENT_SCHEMES.has(scheme);
}

// An address as a URL parser reads it.
export function cleanAddress(address: string): string {
    return address.replace(CONTROL_CHARACTERS, '').replace(EDGE_CONTROLS, '');
}

// A MIME type in lower case, without its parameters, such as `text/html` for `Text/HTML; charset=UTF-8`.
export function mimeEssence(type: string): string {
    return (type.split(';')[0] ?? '').trim().toLowerCase();
}

export function isPictureType(type: string): boolean {
    return mimeEssence(type).startsWith('image/');
}

// The usual extension of a type, such as `csv` for `text/csv`; null for a type with none of its own.
export function extensionForMimeType(type: string): string | null {
    const essence = mimeEssence(type);

    if (Object.hasOwn(MIME_EXTENSIONS, essence)) {
        return MIME_EXTENSIONS[essence] ?? null;
    }

    return MIME_KIND_EXTENSIONS.find((candidate) => candidate.pattern.test(essence))?.extension ?? null;
}

// A download's name as the page gave it, made safe to save: the last part of any path, with no hidden characters,
// none Windows refuses, no leading dot and no device name, at most 200 characters long.
// A download with no name is `download`, and a name with no extension takes its type's.
export function sanitiseDownloadName(name: string, mimeType: string): string {
    const lastPart = name.replace(/\\/g, '/').split('/').pop() ?? '';
    const cleaned = lastPart
        .replace(HIDDEN_CHARACTERS, '')
        .replace(WINDOWS_REFUSED_CHARACTERS, '_')
        .replace(LEADING_DOTS, '')
        .replace(TRAILING_DOTS, '');
    const named = cleaned === '' ? DOWNLOAD_NAME : cleaned;
    const typeExtension = extensionForMimeType(mimeType);
    const withExtension = named.includes('.') || typeExtension == null ? named : `${named}.${typeExtension}`;
    const guarded = DEVICE_NAMES.test(withExtension) ? `_${withExtension}` : withExtension;

    return shortened(guarded);
}

function shortened(name: string): string {
    if (name.length <= DOWNLOAD_NAME_MAX_LENGTH) {
        return name;
    }

    const dot = name.lastIndexOf('.');
    const extension = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : '';

    return `${name.slice(0, DOWNLOAD_NAME_MAX_LENGTH - extension.length)}${extension}`;
}
