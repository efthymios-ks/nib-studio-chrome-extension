// How far a click on an enlarged picture zooms in, and the side-by-side loupe magnifies,
// on the exported diff page, in the studio's diff tab and over a page in the HTML preview alike.
export const PICTURE_ZOOM = 2.5;

export interface PictureSize {
    readonly width: number;
    readonly height: number;
}

export interface PictureZoomOptions {
    readonly window: Window;
    // The box the picture scrolls in.
    readonly body: HTMLElement;
    readonly image: HTMLImageElement;
    // The picture's size, for its shape.
    readonly size: PictureSize;
    // Hears the picture zoom in or fit again, for the cursor over it.
    readonly onZoom: (isZoomed: boolean) => void;
}

export interface PictureZoom {
    readonly isZoomed: () => boolean;
    // Fits the picture inside its box, scrolled back to the start.
    readonly fit: () => void;
    // Zooms in keeping the point under the pointer where it is, or fits the picture again.
    readonly toggle: (pointer: { readonly clientX: number; readonly clientY: number }) => void;
}

// Enlarge's picture: it fits the window, a click zooms in around the pointer and the next fits it again.
export function createPictureZoom(options: PictureZoomOptions): PictureZoom {
    const { window: view, body, image, size } = options;
    let isZoomed = false;

    const fit = (): void => {
        const style = view.getComputedStyle(body);
        const width = body.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight);
        const height = body.clientHeight - pixels(style.paddingTop) - pixels(style.paddingBottom);
        const scale = Math.min(width / size.width, height / size.height);

        if (!Number.isFinite(scale) || scale <= 0) {
            return;
        }

        image.style.width = `${Math.max(1, Math.floor(size.width * scale))}px`;
        body.scrollLeft = 0;
        body.scrollTop = 0;
    };

    const toggle = (pointer: { readonly clientX: number; readonly clientY: number }): void => {
        const rect = image.getBoundingClientRect();
        const x = rect.width > 0 ? (pointer.clientX - rect.left) / rect.width : 0.5;
        const y = rect.height > 0 ? (pointer.clientY - rect.top) / rect.height : 0.5;
        isZoomed = !isZoomed;
        options.onZoom(isZoomed);

        if (!isZoomed) {
            fit();

            return;
        }

        image.style.width = `${rect.width * PICTURE_ZOOM}px`;
        const zoomed = image.getBoundingClientRect();
        body.scrollLeft += zoomed.left + x * zoomed.width - pointer.clientX;
        body.scrollTop += zoomed.top + y * zoomed.height - pointer.clientY;
    };

    return { isZoomed: () => isZoomed, fit, toggle };
}

function pixels(value: string): number {
    const number = Number.parseFloat(value);

    return Number.isNaN(number) ? 0 : number;
}
