import { Window as HappyWindow } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PAGE_CONTENT_MAX_BYTES } from '../common/html/pageContent.js';
import { SANDBOX_CHANNEL, type SandboxMessage } from '../common/html/sandboxMessages.js';
import type { PictureViewer } from './sandboxPictureViewer.js';
import { bridgePageWindows, type PageWindows } from './sandboxWindows.js';

type OpenWindow = (url?: string | URL, target?: string, features?: string) => unknown;

let happy: HappyWindow;
let page: Window;
let activation: { isActive: boolean };
let post: Mock<(message: SandboxMessage) => void>;
let showAsync: Mock<(picture: Blob) => Promise<boolean>>;
let contents: Map<string, Blob>;
let fetchContent: Mock<(address: string) => Promise<unknown>>;
let windows: PageWindows;

beforeEach(() => {
    happy = new HappyWindow({ url: 'chrome-extension://nib/nib-studio/sandbox.html' });
    page = happy as unknown as Window;
    activation = { isActive: false };
    Object.defineProperty(page.navigator, 'userActivation', { configurable: true, value: activation });
    post = vi.fn();
    showAsync = vi.fn(async () => true);
    contents = new Map();
    // Reads the page's own content, as Chrome's fetch reads a blob: or data: address; any other fails, as a revoked one does.
    fetchContent = vi.fn(async (address: string) => {
        const content = contents.get(address);

        if (content == null) {
            throw new TypeError('Failed to fetch');
        }

        return {
            headers: new Headers({ 'content-type': content.type, 'content-length': String(content.size) }),
            blob: async () => content,
            body: null,
        };
    });
    Object.defineProperty(page, 'fetch', { configurable: true, writable: true, value: fetchContent });
    const viewer: PictureViewer = { showAsync };
    windows = bridgePageWindows(page, { post, viewer });
    windows.listen();
});

afterEach(async () => {
    await happy.happyDOM.close();
});

function open(...parameters: Parameters<OpenWindow>): unknown {
    return (page.open as unknown as OpenWindow)(...parameters);
}

// A click or key press in the page, as the browser reports one, with the user activation it brings.
function press(type = 'mousedown'): void {
    const event = new happy.Event(type, { bubbles: true });
    Object.defineProperty(event, 'isTrusted', { value: true });
    page.document.body.dispatchEvent(event as unknown as Event);
    activation.isActive = true;
}

function hold(address: string, parts: BlobPart[], type: string): Blob {
    const blob = new Blob(parts, { type });
    contents.set(address, blob);

    return blob;
}

async function settleAsync(): Promise<void> {
    for (let index = 0; index < 5; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}

describe('bridgePageWindows: window.open', () => {
    it('shows a picture the page opens from a blob: address in the page\'s own viewer, and hands the page a stand-in window', async () => {
        const picture = hold('blob:null/diagram', ['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'image/svg+xml');
        press();

        const opened = open('blob:null/diagram', '_blank');
        await settleAsync();

        expect(opened).toMatchObject({ closed: false });
        expect(showAsync).toHaveBeenCalledWith(picture);
        expect(post).not.toHaveBeenCalled();
    });

    it('shows a data: picture too, of any picture type', async () => {
        const picture = hold('data:image/png;base64,iVBORw0KGgo=', [new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'image/png');
        press('keydown');

        open('data:image/png;base64,iVBORw0KGgo=');
        await settleAsync();

        expect(showAsync).toHaveBeenCalledWith(picture);
    });

    it('hands the studio any other content to open in a tab, with its type and bytes', async () => {
        const report = hold('blob:null/report', ['<h1>Report</h1>'], 'text/html;charset=utf-8');
        press();

        expect(open(new URL('blob:null/report') as unknown as string)).not.toBeNull();
        await settleAsync();

        expect(showAsync).not.toHaveBeenCalled();
        expect(post.mock.calls).toEqual([[{
            channel: SANDBOX_CHANNEL,
            type: 'window',
            isActive: true,
            content: { mimeType: 'text/html', size: report.size, bytes: report },
        }]]);
    });

    it('hands the studio a picture its viewer can\'t draw, for the image preview', async () => {
        const picture = hold('blob:null/photo', ['not really a TIFF'], 'image/tiff');
        showAsync.mockResolvedValue(false);
        press();

        open('blob:null/photo');
        await settleAsync();

        expect(post.mock.calls).toEqual([[{
            channel: SANDBOX_CHANNEL,
            type: 'window',
            isActive: true,
            content: { mimeType: 'image/tiff', size: picture.size, bytes: picture },
        }]]);
    });

    it('hands the studio no bytes past the size cap, only their size, for the toast that says so', async () => {
        contents.set('blob:null/huge', new Blob(['x'], { type: 'application/pdf' }));
        fetchContent.mockResolvedValueOnce({
            headers: new Headers({ 'content-type': 'application/pdf', 'content-length': String(PAGE_CONTENT_MAX_BYTES + 1) }),
            blob: async () => {
                throw new Error('The bytes past the cap are never read.');
            },
            body: null,
        });
        press();

        open('blob:null/huge');
        await settleAsync();

        expect(post.mock.calls).toEqual([[{
            channel: SANDBOX_CHANNEL,
            type: 'window',
            isActive: true,
            content: { mimeType: 'application/pdf', size: PAGE_CONTENT_MAX_BYTES + 1, bytes: null },
        }]]);
    });

    it('follows web, mailto:, tel: and workspace addresses as a click on a link does', () => {
        const addresses = ['https://example.com/', 'mailto:ana@example.com', 'tel:+302100000000', '../data/users.csv', '#results'];

        for (const address of addresses) {
            press();
            expect(open(` ${address}\n`, '_blank')).not.toBeNull();
        }

        expect(post.mock.calls.map(([message]) => message)).toEqual(addresses.map((href) => ({ channel: SANDBOX_CHANNEL, type: 'link', href })));
        expect(fetchContent).not.toHaveBeenCalled();
    });

    it('opens nothing and returns null, as for a blocked pop-up, for no address, about:blank, javascript: or another scheme', async () => {
        for (const parameters of [[], [''], [undefined, 'report-window'], ['about:blank'], ['javascript:alert(1)'], ['file:///C:/win.ini'], ['chrome://settings']] as const) {
            press();
            expect(open(...parameters)).toBeNull();
        }

        await settleAsync();

        expect(post).not.toHaveBeenCalled();
        expect(fetchContent).not.toHaveBeenCalled();
    });

    it('does nothing, quietly, without a click or key press in the page', async () => {
        hold('blob:null/report', ['<h1>Report</h1>'], 'text/html');

        expect(open('blob:null/report')).toBeNull();
        expect(open('https://example.com/')).toBeNull();

        const untrusted = new happy.Event('mousedown', { bubbles: true });
        page.document.body.dispatchEvent(untrusted as unknown as Event);
        activation.isActive = true;

        expect(open('blob:null/report')).toBeNull();

        await settleAsync();

        expect(post).not.toHaveBeenCalled();
        expect(fetchContent).not.toHaveBeenCalled();
        expect(showAsync).not.toHaveBeenCalled();
    });

    it('opens one window for each click or key press, as Chrome opens one pop-up', () => {
        press();

        expect(open('https://example.com/one')).not.toBeNull();
        expect(open('https://example.com/two')).toBeNull();

        press('keydown');

        expect(open('https://example.com/three')).not.toBeNull();
        expect(post.mock.calls.map(([message]) => message.type === 'link' ? message.href : null))
            .toEqual(['https://example.com/one', 'https://example.com/three']);
    });

    it('returns null for a window opened with noopener or noreferrer, as Chrome does', () => {
        press();
        expect(open('https://example.com/', '_blank', 'noopener')).toBeNull();
        press();
        expect(open('https://example.com/', '_blank', 'width=400, NoReferrer')).toBeNull();
        press();
        expect(open('https://example.com/', '_blank', 'noopener=no')).not.toBeNull();
        expect(post).toHaveBeenCalledTimes(3);
    });

    it('hands the page a stand-in window that reaches nothing, which it may close or reassign', () => {
        press();
        const opened = open('https://example.com/') as { closed: boolean; opener: unknown; close(): void; focus(): void };

        opened.opener = null;
        opened.focus();
        opened.close();

        expect(opened.closed).toBe(true);
        expect(Object.keys(opened).sort()).toEqual(['blur', 'close', 'closed', 'focus', 'opener', 'postMessage']);
    });

    it('stays quiet when the page\'s content can no longer be read, such as a revoked blob: address', async () => {
        press();

        expect(open('blob:null/revoked')).not.toBeNull();
        await settleAsync();

        expect(post).not.toHaveBeenCalled();
        expect(showAsync).not.toHaveBeenCalled();
    });
});

describe('bridgePageWindows: downloads', () => {
    it('hands the studio a download link\'s content and name during a click', async () => {
        const csv = hold('blob:null/csv', ['name,total\nAna,10\n'], 'text/csv');
        activation.isActive = true;

        windows.download('blob:null/csv', 'report.csv');
        windows.download('blob:null/csv', 'again.csv');
        await settleAsync();

        expect(post.mock.calls.map(([message]) => message)).toEqual(['report.csv', 'again.csv'].map((name) => ({
            channel: SANDBOX_CHANNEL,
            type: 'download',
            isActive: true,
            name,
            content: { mimeType: 'text/csv', size: csv.size, bytes: csv },
        })));
    });

    it('downloads nothing, quietly, without a click or key press in the page', async () => {
        hold('blob:null/csv', ['a,b'], 'text/csv');

        windows.download('blob:null/csv', 'report.csv');
        await settleAsync();

        expect(post).not.toHaveBeenCalled();
        expect(fetchContent).not.toHaveBeenCalled();
    });

    it('hands the studio no bytes past the size cap', async () => {
        hold('data:text/plain,big', [new Uint8Array(PAGE_CONTENT_MAX_BYTES + 1)], 'text/plain');
        fetchContent.mockImplementationOnce(async (address: string) => ({
            headers: new Headers({ 'content-type': 'text/plain' }),
            blob: async () => contents.get(address),
            body: null,
        }));
        activation.isActive = true;

        windows.download('data:text/plain,big', 'big.txt');
        await settleAsync();

        expect(post.mock.calls).toEqual([[{
            channel: SANDBOX_CHANNEL,
            type: 'download',
            isActive: true,
            name: 'big.txt',
            content: { mimeType: 'text/plain', size: PAGE_CONTENT_MAX_BYTES + 1, bytes: null },
        }]]);
    });
});
