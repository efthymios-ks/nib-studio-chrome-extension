import {
    cleanAddress,
    isPictureType,
    mimeEssence,
    PAGE_CONTENT_MAX_BYTES,
    pageWindowKind,
} from '../common/html/pageContent.js';
import { SANDBOX_CHANNEL, type PageContent, type SandboxMessage } from '../common/html/sandboxMessages.js';
import type { PictureViewer } from './sandboxPictureViewer.js';

export interface PageWindowsOptions {
    readonly post: (message: SandboxMessage) => void;
    // Shows a picture the page opens over the page itself.
    readonly viewer: PictureViewer;
}

export interface PageWindows {
    // Opens an address as `window.open` does, such as the `blob:` or `data:` address of a link the page's user clicks;
    // false when it opens nothing.
    readonly open: (address: string) => boolean;
    // Saves a download link's `blob:` or `data:` content under the name the link gives it, through the studio.
    readonly download: (address: string, name: string) => void;
    // Puts back the listeners that tell one click or key press from the next, which writing the page takes off its window.
    readonly listen: () => void;
}

// A window the studio opened for the page, as `window.open` returns it: only a window's simplest members,
// so a page that checks for a blocked pop-up finds none, while it reaches nothing.
interface StandInWindow {
    closed: boolean;
    opener: unknown;
    readonly close: () => void;
    readonly focus: () => void;
    readonly blur: () => void;
    readonly postMessage: () => void;
}

// The events that give a page a user activation in Chrome; each lets the page open one window.
const ACTIVATING_EVENTS = Object.freeze(['keydown', 'mousedown', 'pointerdown', 'touchend']);
// The features after which Chrome's `window.open` returns null even for a window it opened.
const NO_OPENER_FEATURES = new Set(['noopener', 'noreferrer']);
const FALSE_FEATURE_VALUES = new Set(['no', '0', 'false']);

// Lets the page open windows and start downloads, which the sandbox frame refuses it, through the studio.
// `window.open` is replaced before the page's first script runs:
// - a picture of the page's own, from a `blob:` or `data:` address, shows over the page in the viewer;
// - any other such content goes to the studio, which opens it in a tab;
// - a web, `mailto:`, `tel:` or workspace address goes to the studio, which follows it as a click on a link;
// - anything else, a call with no address included, opens nothing and returns null, as a blocked pop-up does.
// As with links and copies, a window opens only during a click or key press in the page, one for each,
// as Chrome opens one pop-up for each; the studio checks the gesture again on its side.
export function bridgePageWindows(page: Window, options: PageWindowsOptions): PageWindows {
    const { post, viewer } = options;
    let canOpen = false;

    const isActive = (): boolean => page.navigator?.userActivation?.isActive ?? false;

    // A click or key press the browser reports, never one a script makes, lets the page open one more window.
    const onActivation = (event: Event): void => {
        if (event.isTrusted) {
            canOpen = true;
        }
    };

    const takeActivation = (): boolean => {
        if (!isActive() || !canOpen) {
            return false;
        }

        canOpen = false;

        return true;
    };

    const openContentAsync = async (address: string): Promise<void> => {
        const content = await readContentAsync(page, address);

        if (content == null) {
            return;
        }

        if (content.bytes != null && isPictureType(content.mimeType) && await viewer.showAsync(content.bytes)) {
            return;
        }

        post({ channel: SANDBOX_CHANNEL, type: 'window', isActive: true, content });
    };

    const downloadAsync = async (address: string, name: string): Promise<void> => {
        const content = await readContentAsync(page, address);

        if (content != null) {
            post({ channel: SANDBOX_CHANNEL, type: 'download', isActive: true, name, content });
        }
    };

    const open = (address: string): boolean => {
        const kind = pageWindowKind(address);

        if (kind === 'none' || !takeActivation()) {
            return false;
        }

        const cleaned = cleanAddress(address);

        if (kind === 'link') {
            post({ channel: SANDBOX_CHANNEL, type: 'link', href: cleaned });

            return true;
        }

        void openContentAsync(cleaned);

        return true;
    };

    const openWindow = (url?: unknown, _target?: unknown, features?: unknown): StandInWindow | null => {
        const isOpened = open(url == null ? '' : String(url));

        return isOpened && !hasNoOpener(features) ? standInWindow() : null;
    };

    Object.defineProperty(page, 'open', { configurable: true, enumerable: true, writable: true, value: openWindow });

    return {
        open,
        download: (address, name) => {
            // The activation is read now, while the click that started the download is still going on.
            if (isActive()) {
                void downloadAsync(cleanAddress(address), name);
            }
        },
        listen: () => {
            for (const type of ACTIVATING_EVENTS) {
                page.addEventListener(type, onActivation, { capture: true });
            }
        },
    };
}

// The page's content at a `blob:` or `data:` address, which `connect-src` lets it read: its bytes and their type,
// or no bytes when there are more than the studio takes; null when it can't be read, such as at a revoked address.
async function readContentAsync(page: Window, address: string): Promise<PageContent | null> {
    try {
        const response = await page.fetch(address);
        const declaredType = mimeEssence(response.headers.get('content-type') ?? '');
        const declaredSize = Number(response.headers.get('content-length') ?? Number.NaN);

        if (declaredSize > PAGE_CONTENT_MAX_BYTES) {
            void response.body?.cancel();

            return { mimeType: declaredType, size: declaredSize, bytes: null };
        }

        const bytes = await response.blob();
        const mimeType = mimeEssence(bytes.type) || declaredType;

        if (bytes.size > PAGE_CONTENT_MAX_BYTES) {
            return { mimeType, size: bytes.size, bytes: null };
        }

        return { mimeType, size: bytes.size, bytes };
    }
    catch {
        return null;
    }
}

function standInWindow(): StandInWindow {
    const standIn: StandInWindow = {
        closed: false,
        opener: null,
        close: () => {
            standIn.closed = true;
        },
        focus: () => {},
        blur: () => {},
        postMessage: () => {},
    };

    return standIn;
}

// Whether `window.open`'s features ask for `noopener` or `noreferrer`, as in `width=400,noopener`.
function hasNoOpener(features: unknown): boolean {
    if (typeof features !== 'string') {
        return false;
    }

    return features
        .split(/[\s,]+/)
        .map((feature) => feature.split('=').map((part) => part.trim().toLowerCase()))
        .some(([name = '', value = '']) => NO_OPENER_FEATURES.has(name) && !FALSE_FEATURE_VALUES.has(value));
}
