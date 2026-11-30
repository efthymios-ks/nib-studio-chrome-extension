import { createPictureZoom, type PictureSize } from '../common/html/pictureZoom.js';

// Shows a picture the page opens in a window over the page instead, as Enlarge does on the exported diff page:
// it fits the window, a click zooms in around the pointer and the next fits it again,
// and Esc, ✕ or a click outside the picture closes it.
export interface PictureViewer {
    // Shows the picture over the page; false, showing nothing, for a picture the browser can't draw.
    showAsync(picture: Blob): Promise<boolean>;
}

const HOST_NAME = 'nib-studio-picture';
const LABEL = 'Picture from the page';
const HINT = 'Click the picture to zoom in or out';
// An inline !important declaration wins over any of the page's style sheets, so the host keeps no property of the
// page's and stays drawn; its closed shadow root keeps the page's selectors and scripts off the viewer inside.
const HOST_STYLE = 'all: initial !important; display: block !important;';
// The size a picture with none of its own takes, such as an SVG with no width or height.
const DEFAULT_SIZE = Object.freeze({ width: 300, height: 150 });
// The width at which the viewer measures the picture's shape before it fits it to the window.
const SHAPE_WIDTH = 1000;
const ESCAPE_KEY = 'Escape';
// The same look as Enlarge's dialog on the exported diff page.
const VIEWER_STYLE = `.viewer {
    box-sizing: border-box;
    width: 96vw;
    max-width: none;
    height: 96vh;
    max-height: none;
    margin: auto;
    padding: 0;
    font: 14px/1.4 system-ui, sans-serif;
    color: #172b4d;
    background: #ffffff;
    border: none;
    border-radius: 8px;
    box-shadow: 0 8px 32px rgb(9 30 66 / 30%);
    overflow: hidden;
}

.viewer[open] {
    display: flex;
    flex-direction: column;
}

.viewer::backdrop {
    background: rgb(9 30 66 / 54%);
}

.viewer-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-bottom: 1px solid #dfe1e6;
}

.viewer-hint {
    flex: 1;
    font-size: 12px;
    color: #5e6c84;
}

.viewer-close {
    padding: 4px 10px;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
    color: #42526e;
    background: #f4f5f7;
    border: 1px solid #dfe1e6;
    border-radius: 4px;
    cursor: pointer;
}

.viewer-close:hover {
    background: #e9ebee;
}

.viewer-body {
    flex: 1;
    display: flex;
    min-height: 0;
    padding: 16px;
    overflow: auto;
    overscroll-behavior: contain;
}

.viewer-body img {
    flex: none;
    max-width: none;
    height: auto;
    margin: auto;
    cursor: zoom-in;
}

.viewer[data-zoomed] .viewer-body img {
    cursor: zoom-out;
}`;

// The viewer draws its picture from an address of its own, which `img-src blob:` allows,
// and frees it once the viewer closes. It is a modal dialog, so it shows over everything the page shows.
export function createPictureViewer(page: Window): PictureViewer {
    const urls = (page as Window & { readonly URL: typeof URL }).URL;
    let closeShown: (() => void) | null = null;

    const showAsync = async (picture: Blob): Promise<boolean> => {
        const url = urls.createObjectURL(picture);
        const image = page.document.createElement('img');
        image.alt = LABEL;
        image.src = url;

        try {
            await image.decode();
        }
        catch {
            urls.revokeObjectURL(url);

            return false;
        }

        closeShown?.();
        const { host, dialog, body } = buildViewer(page.document, image);
        page.document.documentElement.append(host);
        dialog.showModal();
        const zoom = createPictureZoom({
            window: page,
            body,
            image,
            size: pictureShape(image),
            onZoom: (isZoomed) => dialog.toggleAttribute('data-zoomed', isZoomed),
        });
        zoom.fit();
        const close = (): void => dialog.close();
        const onResize = (): void => {
            if (!zoom.isZoomed()) {
                zoom.fit();
            }
        };

        // The page's own handlers never hear of a click or key press in the viewer, so a key such as Esc,
        // which may close a dialog of the page's, closes the viewer alone. Ctrl+S still saves.
        dialog.addEventListener('click', (event) => {
            event.stopPropagation();
            const target = event.target as Element;

            if (target === image) {
                zoom.toggle(event);

                return;
            }

            // A click on the backdrop outside the box lands on the dialog itself.
            if (target === dialog || target === body || target.closest('.viewer-close') != null) {
                close();
            }
        });
        dialog.addEventListener('keydown', (event) => {
            if (!event.ctrlKey && !event.metaKey) {
                event.stopPropagation();
            }

            if (event.key === ESCAPE_KEY) {
                event.preventDefault();
                close();
            }
        });
        dialog.addEventListener('close', () => {
            host.remove();
            urls.revokeObjectURL(url);
            page.removeEventListener('resize', onResize);

            if (closeShown === close) {
                closeShown = null;
            }
        });
        page.addEventListener('resize', onResize);
        closeShown = close;

        return true;
    };

    return { showAsync };
}

interface ViewerParts {
    readonly host: HTMLElement;
    readonly dialog: HTMLDialogElement;
    readonly body: HTMLElement;
}

// The viewer's host, with the dialog in its closed shadow root: a header with the hint and ✕, and the picture below.
function buildViewer(document: Document, image: HTMLImageElement): ViewerParts {
    const element = <K extends keyof HTMLElementTagNameMap>(name: K, className: string): HTMLElementTagNameMap[K] => {
        const created = document.createElement(name);
        created.className = className;

        return created;
    };
    const host = document.createElement(HOST_NAME);
    host.setAttribute('style', HOST_STYLE);
    const style = document.createElement('style');
    style.textContent = VIEWER_STYLE;
    const dialog = element('dialog', 'viewer');
    dialog.setAttribute('aria-label', LABEL);
    const head = element('div', 'viewer-head');
    const hint = element('span', 'viewer-hint');
    hint.textContent = HINT;
    const closeButton = element('button', 'viewer-close');
    closeButton.type = 'button';
    closeButton.title = 'Close (Esc)';
    closeButton.setAttribute('aria-label', 'Close');
    closeButton.textContent = '✕';
    const body = element('div', 'viewer-body');
    head.append(hint, closeButton);
    body.append(image);
    dialog.append(head, body);
    host.attachShadow({ mode: 'closed' }).append(style, dialog);

    return { host, dialog, body };
}

// The picture's shape as the browser draws it, which an SVG with a viewBox and no size of its own has too;
// the size it would have on its own when it isn't drawn.
function pictureShape(image: HTMLImageElement): PictureSize {
    image.style.width = `${SHAPE_WIDTH}px`;
    const rect = image.getBoundingClientRect();

    if (rect.width > 0 && rect.height > 0) {
        return { width: rect.width, height: rect.height };
    }

    return {
        width: image.naturalWidth > 0 ? image.naturalWidth : DEFAULT_SIZE.width,
        height: image.naturalHeight > 0 ? image.naturalHeight : DEFAULT_SIZE.height,
    };
}
