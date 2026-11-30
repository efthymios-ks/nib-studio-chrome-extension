import { Window as HappyWindow } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { createPictureViewer, type PictureViewer } from './sandboxPictureViewer.js';

let happy: HappyWindow;
let page: Window;
let viewer: PictureViewer;
let attachShadow: MockInstance<(init: ShadowRootInit) => ShadowRoot>;

beforeEach(() => {
    happy = new HappyWindow({ url: 'chrome-extension://nib/nib-studio/sandbox.html' });
    page = happy as unknown as Window;
    page.document.body.innerHTML = '<h1>Page</h1><style>* { display: none !important; } dialog, img { width: 1px; }</style>';
    attachShadow = vi.spyOn(happy.HTMLElement.prototype as unknown as HTMLElement, 'attachShadow');
    viewer = createPictureViewer(page);
});

afterEach(async () => {
    vi.restoreAllMocks();
    await happy.happyDOM.close();
});

function svg(): Blob {
    return new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/>'], { type: 'image/svg+xml' });
}

// The viewer's closed shadow root, which only the viewer holds; the tests take it as it is made.
function shadow(): ShadowRoot {
    const root = attachShadow.mock.results.at(-1)?.value as ShadowRoot | undefined;

    if (root == null) {
        throw new Error('No viewer was shown');
    }

    return root;
}

function hosts(): Element[] {
    return [...page.document.documentElement.children].filter((element) => element.localName === 'nib-studio-picture');
}

function dialog(): HTMLDialogElement {
    return shadow().querySelector('dialog')!;
}

function image(): HTMLImageElement {
    return shadow().querySelector('img')!;
}

function click(target: Element, init: { readonly clientX?: number; readonly clientY?: number } = {}): void {
    target.dispatchEvent(new happy.MouseEvent('click', { bubbles: true, composed: true, cancelable: true, ...init }) as unknown as Event);
}

describe('createPictureViewer', () => {
    it('shows the picture over the page in a modal dialog of its own, in a closed shadow root', async () => {
        const createObjectUrl = vi.spyOn(happy.URL, 'createObjectURL');

        expect(await viewer.showAsync(svg())).toBe(true);

        expect(attachShadow).toHaveBeenCalledWith({ mode: 'closed' });
        expect(hosts()).toHaveLength(1);
        expect(hosts()[0]?.shadowRoot).toBeNull();
        expect(dialog().open).toBe(true);
        expect(dialog().getAttribute('aria-label')).toBe('Picture from the page');
        expect(image().getAttribute('src')).toBe(createObjectUrl.mock.results[0]?.value);
        expect(image().getAttribute('alt')).toBe('Picture from the page');
        expect(shadow().textContent).toContain('Click the picture to zoom in or out');
        expect(shadow().querySelector('button')?.getAttribute('aria-label')).toBe('Close');
    });

    it('keeps the page\'s styles off it: its host resets every property, and its own styles live in its shadow root', async () => {
        await viewer.showAsync(svg());
        const style = hosts()[0]?.getAttribute('style') ?? '';

        expect(style).toContain('all: initial !important');
        expect(style).toContain('display: block !important');
        expect(shadow().querySelector('style')?.textContent).toContain('.viewer[open]');
    });

    it('zooms in on a click on the picture, and fits it to the window again on the next', async () => {
        await viewer.showAsync(svg());

        click(image(), { clientX: 20, clientY: 10 });

        expect(dialog().hasAttribute('data-zoomed')).toBe(true);
        expect(dialog().open).toBe(true);

        click(image());

        expect(dialog().hasAttribute('data-zoomed')).toBe(false);
    });

    it('closes on ✕, Esc and a click outside the picture, taking itself off the page and freeing the picture\'s address', async () => {
        const revokeObjectUrl = vi.spyOn(happy.URL, 'revokeObjectURL');

        await viewer.showAsync(svg());
        click(shadow().querySelector('button')!);

        expect(hosts()).toEqual([]);
        expect(revokeObjectUrl).toHaveBeenCalledTimes(1);

        await viewer.showAsync(svg());
        dialog().dispatchEvent(new happy.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }) as unknown as Event);

        expect(hosts()).toEqual([]);

        await viewer.showAsync(svg());
        click(dialog());

        expect(hosts()).toEqual([]);

        await viewer.showAsync(svg());
        click(shadow().querySelector('.viewer-body')!);

        expect(hosts()).toEqual([]);
        expect(revokeObjectUrl).toHaveBeenCalledTimes(4);
    });

    it('keeps its clicks and keys from the page\'s own handlers, so Esc closes it alone', async () => {
        const heard: string[] = [];
        page.document.addEventListener('click', () => heard.push('click'));
        page.document.addEventListener('keydown', (event) => heard.push(`key ${event.key}`));
        await viewer.showAsync(svg());

        click(image());
        dialog().dispatchEvent(new happy.KeyboardEvent('keydown', { key: 'n', bubbles: true, composed: true }) as unknown as Event);
        dialog().dispatchEvent(new happy.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }) as unknown as Event);

        expect(heard).toEqual([]);
    });

    it('shows one picture at a time: the next replaces the one shown', async () => {
        await viewer.showAsync(svg());
        await viewer.showAsync(svg());

        expect(hosts()).toHaveLength(1);
        expect(dialog().open).toBe(true);
    });

    it('shows nothing, and says so, for a picture the browser can\'t draw', async () => {
        vi.spyOn(happy.HTMLImageElement.prototype as unknown as HTMLImageElement, 'decode').mockRejectedValue(new Error('The source image cannot be decoded.'));
        const revokeObjectUrl = vi.spyOn(happy.URL, 'revokeObjectURL');

        expect(await viewer.showAsync(new Blob(['not a picture'], { type: 'image/tiff' }))).toBe(false);

        expect(hosts()).toEqual([]);
        expect(revokeObjectUrl).toHaveBeenCalledTimes(1);
    });
});
