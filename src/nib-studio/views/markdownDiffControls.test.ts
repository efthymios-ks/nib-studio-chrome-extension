import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDiffDocumentHtmlAsync } from '../../common/diff/diffHtml.js';
import { buildMarkdownDiffDocument } from '../../common/diff/markdownDiffDocument.js';
import { renderMarkdown } from '../../common/markdown/preview.js';
import { attachMarkdownDiffControls } from './markdownDiffControls.js';
import { attachCodeCopyHandler } from './markdownCodeCopy.js';
import { buildMermaidTools } from './mermaidBridge.js';

const ORIGINAL = [
    '# Guide',
    '',
    'First paragraph.',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    'Last paragraph.',
    '',
].join('\n');

const MODIFIED = [
    '# Guide',
    '',
    'First paragraph, edited.',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> C',
    '```',
    '',
    'Last paragraph.',
    '',
    'A new closing paragraph.',
    '',
].join('\n');

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';

async function loadDiffDocumentAsync(originalText = ORIGINAL, modifiedText = MODIFIED): Promise<Document> {
    const diffDocument = buildMarkdownDiffDocument({
        original: { name: 'architecture.md', source: 'file', path: 'docs/architecture.md' },
        modified: { name: 'architecture-v2.md', source: 'file', path: 'docs/architecture-v2.md' },
        originalText,
        modifiedText,
    });
    const html = await renderDiffDocumentHtmlAsync(diffDocument, { renderMermaid: async () => SVG });
    const parsed = new DOMParser().parseFromString(html, 'text/html');

    for (const script of parsed.querySelectorAll('script')) {
        script.remove();
    }

    document.head.innerHTML = parsed.head.innerHTML;
    document.body.className = parsed.body.className;
    document.body.innerHTML = parsed.body.innerHTML;
    attachMarkdownDiffControls(document);

    return document;
}

function click(selector: string): void {
    const element = document.querySelector<HTMLElement>(selector);

    if (element == null) {
        throw new Error(`${selector} not found.`);
    }

    element.click();
}

describe('attachMarkdownDiffControls', () => {
    let writeText: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        // happy-dom has no layout, so report every element as rendered.
        vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
        writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    it('shows the real file names', async () => {
        const frame = await loadDiffDocumentAsync();

        expect(frame.querySelector('.md-meta')?.textContent).toContain('architecture.md');
        expect(frame.querySelector('.md-meta')?.textContent).toContain('architecture-v2.md');
        expect(frame.querySelector('.md-meta')?.textContent).not.toContain('original.md');
    });

    it('switches between Diff, Before and After', async () => {
        const frame = await loadDiffDocumentAsync();

        click('.md-bar [data-view="after"]');
        expect(frame.body.classList.contains('md-v-after')).toBe(true);
        expect(frame.querySelector('[data-view="after"]')?.getAttribute('aria-pressed')).toBe('true');

        click('.md-bar [data-view="before"]');
        expect(frame.body.classList.contains('md-v-before')).toBe(true);
        expect(frame.body.classList.contains('md-v-after')).toBe(false);
    });

    it('steps through changes', async () => {
        const frame = await loadDiffDocumentAsync();
        const total = frame.querySelectorAll('.md-nav a').length;

        expect(total).toBeGreaterThan(1);

        click('.md-bar [data-step="1"]');
        expect(frame.querySelector('.md-pos')?.textContent).toMatch(new RegExp(`^\\d+ / ${total}$`));
        expect(frame.querySelector('.md-flash')).not.toBeNull();
    });

    it('opens the side-by-side modal and moves inside it', async () => {
        const frame = await loadDiffDocumentAsync();
        const modal = frame.querySelector<HTMLElement>('.md-modal');

        click('.md-review');
        expect(modal?.hidden).toBe(false);
        expect(frame.querySelector('.md-side-after')?.childElementCount).toBeGreaterThan(0);

        const opened = Number.parseInt(frame.querySelector('.md-modal-pos')?.textContent ?? '', 10);
        expect(opened).toBeGreaterThan(1);

        click('.md-modal [data-move="-1"]');
        expect(frame.querySelector('.md-modal-pos')?.textContent).toMatch(new RegExp(`^${opened - 1} /`));

        click('.md-modal-x');
        expect(modal?.hidden).toBe(true);
    });

    it('jumps to a change from the Changes list', async () => {
        const frame = await loadDiffDocumentAsync();
        const links = frame.querySelectorAll<HTMLAnchorElement>('.md-nav a');
        const last = links[links.length - 1];
        const targetId = last?.getAttribute('href')?.slice(1) ?? '';

        last?.click();

        expect(frame.getElementById(targetId)?.classList.contains('md-flash')).toBe(true);
        expect(frame.querySelector('.md-modal')?.hasAttribute('hidden')).toBe(true);
    });

    it('copies Mermaid source', async () => {
        await loadDiffDocumentAsync();

        click('.md-copy');
        await Promise.resolve();
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining('flowchart LR'));
    });

    it('enlarges the diagram in the page\'s own dialog, as the exported page does, with no window of its own', async () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const createObjectUrl = vi.spyOn(URL, 'createObjectURL');
        const frame = await loadDiffDocumentAsync();
        const zoom = frame.querySelector<HTMLDialogElement>('.md-zoom')!;
        const picture = frame.querySelector('.md-enlarge')?.closest('.md-pane, .md-diff, .md-mermaid')?.querySelector('img');

        expect(zoom.open).toBe(false);
        expect(picture?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);

        click('.md-enlarge');
        const shown = zoom.querySelector('img');

        expect(zoom.open).toBe(true);
        expect(shown?.getAttribute('src')).toBe(picture?.getAttribute('src'));
        expect(shown?.getAttribute('alt')).toBe('Enlarged diagram');
        expect(frame.documentElement.classList.contains('md-locked')).toBe(true);

        // A click on the diagram zooms in around the pointer, and the next one fits it to the window again.
        shown?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 12, clientY: 8 }));
        expect(zoom.classList.contains('md-zoom-in')).toBe(true);

        shown?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(zoom.classList.contains('md-zoom-in')).toBe(false);

        click('.md-zoom-x');
        expect(zoom.open).toBe(false);
        expect(zoom.querySelector('img')).toBeNull();
        expect(frame.documentElement.classList.contains('md-locked')).toBe(false);

        // A click outside the diagram, on the dialog's backdrop, closes it, and so does Esc.
        click('.md-enlarge');
        zoom.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(zoom.open).toBe(false);

        click('.md-enlarge');
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(zoom.open).toBe(false);
        expect(frame.querySelector<HTMLElement>('.md-modal')?.hidden).toBe(true);
        expect(open).not.toHaveBeenCalled();
        expect(createObjectUrl).not.toHaveBeenCalled();
    });

    it('keeps the side-by-side compare open when Esc closes an enlarged diagram over it', async () => {
        const frame = await loadDiffDocumentAsync();
        const zoom = frame.querySelector<HTMLDialogElement>('.md-zoom')!;

        click('.md-review');
        click('.md-enlarge');
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        expect(zoom.open).toBe(false);
        expect(frame.querySelector<HTMLElement>('.md-modal')?.hidden).toBe(false);
        expect(frame.documentElement.classList.contains('md-locked')).toBe(true);
    });

    it('shows hard breaks as line breaks and code spans as they are, in the page and the side-by-side compare', async () => {
        const original = [
            'Keep line one',
            'line two.',
            '',
            'Run `npm run build` with `a*b*c` and *real* emphasis.',
            '',
        ].join('\n');
        const modified = [
            'Keep line one  ',
            'line two.',
            '',
            'Run `npm run test` with `a*b*c` and *real* emphasis.',
            '',
        ].join('\n');
        const frame = await loadDiffDocumentAsync(original, modified);

        expect(frame.querySelector('.md-nav-h')?.textContent).toBe('Changes (2)');
        expect(frame.querySelector('#chg1')?.innerHTML).toBe('Keep line one<del> </del><ins><br></ins>line two.');
        expect(frame.querySelector('#chg2')?.innerHTML).toBe(
            'Run <code>npm run <del>build</del><ins>test</ins></code> with <code>a*b*c</code> and <em>real</em> emphasis.',
        );

        click('#chg1');
        expect(frame.querySelector('.md-side-before p')?.innerHTML).toBe('Keep line one<del> </del><ins><br></ins>line two.');
        expect(frame.querySelector('.md-side-after p')?.innerHTML).toBe('Keep line one<del> </del><ins><br></ins>line two.');

        click('.md-modal [data-move="1"]');
        expect(frame.querySelectorAll('.md-side-after code em, .md-side-after code a')).toHaveLength(0);
        expect([...frame.querySelectorAll('.md-side-after code')].map((code) => code.textContent)).toEqual(['npm run buildtest', 'a*b*c']);
    });

    it('labels the controls in the UI language', async () => {
        const frame = await loadDiffDocumentAsync();
        const count = frame.querySelectorAll('.md-nav a').length;

        expect(frame.querySelector('.md-nav-h')?.textContent).toBe(`Changes (${count})`);
        expect(frame.querySelector('.md-copy')?.textContent).toContain('Copy Mermaid');
    });
});

describe('attachCodeCopyHandler', () => {
    it('copies a fenced code block', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const container = document.createElement('div');
        container.innerHTML = renderMarkdown('```ts\nconst answer = 42;\n```\n', { hasCopyButtons: true }).html;
        document.body.append(container);
        attachCodeCopyHandler(container);

        container.querySelector<HTMLButtonElement>('.md-code-copy')?.click();
        await Promise.resolve();

        expect(writeText).toHaveBeenCalledWith('const answer = 42;');
        container.remove();
    });
});

describe('buildMermaidTools', () => {
    it('copies the diagram source and opens the diagram in a new tab', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const tools = buildMermaidTools('flowchart LR\n  A --> B', SVG);

        tools.querySelector<HTMLButtonElement>('.md-mermaid-copy')?.click();
        await Promise.resolve();
        tools.querySelector<HTMLButtonElement>('.md-mermaid-enlarge')?.click();

        expect(writeText).toHaveBeenCalledWith('flowchart LR\n  A --> B');
        expect(open).toHaveBeenCalledWith(expect.stringMatching(/^blob:/), '_blank', 'noopener');
        open.mockRestore();
    });
});
