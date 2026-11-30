import { isLargeTableFile } from '../../common/csv/csvLimits.js';
import { resolveFileType } from '../../common/fs/fileTypes.js';
import { extensionForMimeType } from '../../common/html/pageContent.js';
import { readTextBlobAsync } from '../../common/text/textEncoding.js';
import { looksLikeTextFileAsync } from '../../common/text/textSniff.js';
import type { OpenedPageContent } from '../views/htmlPreview.js';
import { holdsNoText } from '../views/viewerKinds.js';
import { externalTabPath, textFromDisk, type OpenFile } from './store.js';

const DEFAULT_PAGE_NAME = 'Page';
const TEXT_EXTENSION = 'txt';
const BYTES_EXTENSION = 'bin';
// A trailing number, as in `Analysis-Diff 2`, which a tab of content a page opened carries.
const TRAILING_NUMBER = / \d+$/;
const PATTERN_CHARACTERS = /[.*+?^${}()|[\]\\]/g;

// The name of a tab of content a page opened: the page's name, a number and the content's extension,
// such as `Analysis-Diff 1.html`, numbered on after the open tabs named so.
// Content a numbered tab opens is numbered with the page that tab came from.
export function pageContentTabName(pageName: string, extension: string, openNames: Iterable<string>): string {
    const dot = pageName.lastIndexOf('.');
    const withoutExtension = dot < 0 ? pageName : pageName.slice(0, dot);
    const base = withoutExtension.replace(TRAILING_NUMBER, '') || DEFAULT_PAGE_NAME;
    const numbered = new RegExp(`^${base.replace(PATTERN_CHARACTERS, '\\$&')} (\\d+)\\.[^.]+$`, 'i');
    const numbers = [...openNames]
        .map((name) => numbered.exec(name)?.[1])
        .filter((number) => number != null)
        .map(Number);

    return `${base} ${numbers.length === 0 ? 1 : Math.max(...numbers) + 1}.${extension}`;
}

// An unsaved tab of its own for content a page opened, outside any folder until it is saved, as a paste is:
// text by its type, or by its bytes when it has no known type, and anything else as a file for its preview.
export async function pageContentTabAsync(
    content: OpenedPageContent,
    options: { readonly id: number; readonly pageName: string; readonly openNames: Iterable<string> },
): Promise<OpenFile> {
    const looksLikeText = await looksLikeTextFileAsync(content.bytes);
    const extension = extensionForMimeType(content.mimeType) ?? (looksLikeText ? TEXT_EXTENSION : BYTES_EXTENSION);
    const name = pageContentTabName(options.pageName, extension, options.openNames);
    const file = new File([content.bytes], name, { type: content.mimeType });
    const typeId = resolveFileType(name).id;
    const isLarge = isLargeTableFile(name, file.size);
    const isBinary = typeId === 'unknown' && !looksLikeText;
    const shared = {
        path: externalTabPath(options.id, name),
        dirty: true,
        view: 'editor',
        preview: false,
        external: { handle: null, pasted: true, openedBy: options.pageName },
        ...(isLarge ? { large: true } : {}),
        ...(isBinary ? { binary: true } : {}),
    } as const;

    // A workbook is read from its file, as a preview is.
    if (isLarge || isBinary || typeId === 'excel' || holdsNoText(name)) {
        return { ...shared, text: '', originalText: '', lineEnding: '\n', file };
    }

    const { text, encoding } = await readTextBlobAsync(file);

    return { ...shared, ...textFromDisk(text, encoding), originalText: '', file: null };
}
