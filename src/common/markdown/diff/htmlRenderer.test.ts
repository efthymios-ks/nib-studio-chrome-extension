import { Window as HappyWindow } from 'happy-dom';
import { afterAll, describe, expect, it } from 'vitest';

import { compareMarkdown } from './comparer.js';
import { renderDiffHtmlAsync } from './htmlRenderer.js';
import type { MarkdownDiff, MermaidRenderer } from './types.js';

const diffOf = (original: string, modified: string): MarkdownDiff => {
    return compareMarkdown(original, modified, {
        includeUnchanged: true,
        originalName: 'original.md',
        modifiedName: 'modified.md',
    });
};

// Compares both texts and draws the page, as a caller holding only the two texts does.
const pageOfAsync = async (original: string, modified: string, options: { title?: string; changesOnly?: boolean } = {}): Promise<string> => {
    const diff = compareMarkdown(original, modified, { includeUnchanged: !(options.changesOnly ?? false) });
    const { html } = await renderDiffHtmlAsync(diff, options);

    return html;
};

describe('renderDiffHtmlAsync — basic structure', () => {
    it('emits the Changes index, floating view bar and modal markup', async () => {
        const original = '# Title\n\nFirst paragraph.\n';
        const modified = '# Title\n\nFirst paragraph edited.\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('<div class="md-nav">');
        expect(html).toContain('Changes (');
        expect(html).toContain('<div class="md-bar"');
        expect(html).toContain('data-view="diff"');
        expect(html).toContain('data-view="before"');
        expect(html).toContain('data-view="after"');
        expect(html).toContain('class="md-modal"');
        expect(html).toContain('md-side-before');
        expect(html).toContain('md-side-after');
    });

    it('produces ins/del hunks on a tweaked paragraph', async () => {
        const original = 'The quick brown fox jumps over the lazy dog.';
        const modified = 'The quick brown fox leaps over the lazy dog.';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('<ins>');
        expect(html).toContain('<del>');
        expect(html).toContain('id="chg1"');
    });

    it('wraps a pure paragraph addition in md-blk-add + md-block', async () => {
        const original = '# Title\n\nFirst.\n';
        const modified = '# Title\n\nFirst.\n\nSecond added.\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('md-blk-add');
        expect(html).toContain('md-block');
    });

    it('wraps a pure paragraph removal in md-blk-del + md-block', async () => {
        const original = '# Title\n\nFirst.\n\nSecond.\n';
        const modified = '# Title\n\nFirst.\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('md-blk-del');
        expect(html).toContain('md-block');
    });

    it('groups the Changes index by nearest heading', async () => {
        const original = '# A\n\npara1.\n\n# B\n\npara2.\n';
        const modified = '# A\n\npara1 edited.\n\n# B\n\npara2 edited.\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        // Each section gets its own md-sec div with md-sec-h heading.
        expect(html).toMatch(/<div class="md-sec">.*?A.*?<\/div>/s);
        expect(html).toMatch(/<div class="md-sec">.*?B.*?<\/div>/s);
    });

    it('omits unchanged blocks when changesOnly is on', async () => {
        const original = '# Title\n\nUnchanged paragraph.\n\nSecond paragraph.\n';
        const modified = '# Title\n\nUnchanged paragraph.\n\nSecond paragraph edited.\n';
        const diff = diffOf(original, modified);

        const full = await renderDiffHtmlAsync(diff);
        const only = await renderDiffHtmlAsync(diff, { changesOnly: true });

        expect(full.html).toContain('Unchanged paragraph');
        expect(only.html).not.toContain('Unchanged paragraph');
        // Index stays non-empty either way.
        expect(only.html).toContain('Changes (');
    });

    it('renders column and row band classes for a changed table', async () => {
        const original = [
            '| Name | Role |',
            '|------|------|',
            '| Alice | lead |',
            '',
        ].join('\n');
        const modified = [
            '| Name | Role | Shift |',
            '|------|------|-------|',
            '| Alice | lead | day |',
            '| Bob | junior | night |',
            '',
        ].join('\n');
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('md-col-add');
        expect(html).toContain('md-row-add');
    });

    it('does not fetch any external resources', async () => {
        const diff = diffOf('# A\n\npara.\n', '# A\n\npara edited.\n');
        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).not.toMatch(/https?:\/\//i);
        expect(html).not.toMatch(/<link\s+[^>]*href=/i);
        expect(html).not.toMatch(/<script\s+[^>]*src=/i);
    });
});

describe('renderDiffHtmlAsync — mermaid pathway', () => {
    const svgOf: MermaidRenderer = async (source: string) => {
        return `<svg xmlns="http://www.w3.org/2000/svg" aria-label="${source.length}"><g/></svg>`;
    };

    it('renders md-pane-b and md-pane-a with an svg when renderer is supplied', async () => {
        const original = '```mermaid\ngraph TD\nA --> B\n```\n';
        const modified = '```mermaid\ngraph TD\nA --> C\n```\n';
        const diff = diffOf(original, modified);

        const { html, stats } = await renderDiffHtmlAsync(diff, { renderMermaid: svgOf });

        expect(html).toContain('md-pane-b');
        expect(html).toContain('md-pane-a');
        // The SVG is base64'd into a data URL.
        expect(html).toContain('data:image/svg+xml;base64,');
        expect(stats.diagramsDrawn).toBeGreaterThanOrEqual(2);
    });

    it('falls back to a diffed code block when no renderer is supplied', async () => {
        const original = '```mermaid\ngraph TD\nA --> B\n```\n';
        const modified = '```mermaid\ngraph TD\nA --> C\n```\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).not.toContain('data:image/svg+xml;base64,');
        expect(html).toContain('md-src');
    });

    it('shows a New badge for an added diagram', async () => {
        const original = '# Title\n\npara.\n';
        const modified = '# Title\n\npara.\n\n```mermaid\ngraph TD\nA --> B\n```\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff, { renderMermaid: svgOf });

        expect(html).toContain('md-badge-new');
        expect(html).toMatch(/md-blk-add[^"]*"[^>]*>\s*<div class="md-badge md-badge-new">New<\/div>/);
    });

    it('shows a Removed badge for a removed diagram', async () => {
        const original = '# Title\n\npara.\n\n```mermaid\ngraph TD\nA --> B\n```\n';
        const modified = '# Title\n\npara.\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff, { renderMermaid: svgOf });

        expect(html).toContain('md-badge-old');
        expect(html).toMatch(/md-blk-del[^"]*"[^>]*>\s*<div class="md-badge md-badge-old">Removed<\/div>/);
    });

    it('counts a mermaid render failure as a diagramsFailed', async () => {
        const failingRenderer: MermaidRenderer = async () => null;
        const original = '```mermaid\ngraph TD\nA --> B\n```\n';
        const modified = '```mermaid\ngraph TD\nA --> C\n```\n';
        const diff = diffOf(original, modified);

        const { stats } = await renderDiffHtmlAsync(diff, { renderMermaid: failingRenderer });

        expect(stats.diagramsFailed).toBeGreaterThan(0);
        expect(stats.diagramsDrawn).toBe(0);
    });

    it('prints without its buttons, bar and tabs, and prints both sides of a changed diagram, each named', async () => {
        const original = '```mermaid\ngraph TD\nA --> B\n```\n';
        const modified = '```mermaid\ngraph TD\nA --> C\n```\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff, { renderMermaid: svgOf });
        const print = /@media print\{([^]*?)\n\}/.exec(html)?.[1] ?? '';

        expect(html).toContain('Copy Mermaid');
        expect(print).toContain('.md-bar,.md-modal,.md-lens,.md-tools,.md-tabbar,.md-zoom{display:none!important;}');
        expect(print).toContain('.md-v-diff .md-panes .md-pane{display:block!important;}');
        expect(print).toContain('.md-v-diff .md-pane-b::before{content:"Before";}');
        expect(print).toContain('.md-v-diff .md-pane-a::before{content:"After";}');
    });
});

describe('renderDiffHtmlAsync — code gutters', () => {
    it('emits md-add and md-del line classes for a code change', async () => {
        const original = '```ts\nconst x = 1;\nconst y = 2;\n```\n';
        const modified = '```ts\nconst x = 1;\nconst y = 42;\n```\n';
        const diff = diffOf(original, modified);

        const { html } = await renderDiffHtmlAsync(diff);

        expect(html).toContain('md-l md-add');
        expect(html).toContain('md-l md-del');
    });
});

describe('renderDiffHtmlAsync — end to end', () => {
    it('produces Changes (0) and no diff markers when inputs are identical', async () => {
        const source = '# Title\n\nSame text both sides.\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('Changes (0)');
        expect(html).not.toContain('<ins>');
        expect(html).not.toContain('<del>');
        // Classes appear in the inline CSS declarations, so check attribute usage, not string presence.
        expect(html).not.toMatch(/class="[^"]*\bmd-blk-add\b/);
        expect(html).not.toMatch(/class="[^"]*\bmd-blk-del\b/);
    });

    it('counts the number of changed blocks in the nav', async () => {
        const original = '# A\n\nFirst.\n\n# B\n\nSecond.\n';
        const modified = '# A\n\nFirst edited.\n\n# B\n\nSecond.\n\nNew para.\n';
        const html = await pageOfAsync(original, modified);

        // One modified paragraph and one added paragraph.
        expect(html).toContain('Changes (2)');
        expect(html).toContain('id="chg1"');
        expect(html).toContain('id="chg2"');
    });

    it('emits readable labels, not bare diff fragments', async () => {
        const html = await pageOfAsync('The old sentence here.', 'The new sentence here.');

        // The nav label is a window of the new text, not a bare "new".
        const labelMatch = html.match(/<span class="md-c-l">([^<]+)<\/span>/);
        expect(labelMatch).not.toBeNull();
        expect(labelMatch![1]!.length).toBeGreaterThan(3);
        expect(labelMatch![1]).toContain('sentence');
    });

    it('is self-contained: no external style or script URLs', async () => {
        const html = await pageOfAsync('# A\n\npara.\n', '# A\n\npara edit.\n');

        expect(html).not.toMatch(/<link[^>]*rel=["']stylesheet/i);
        expect(html).not.toMatch(/<script[^>]*\ssrc=/i);
        expect(html).not.toMatch(/https?:\/\//);
    });

    it('respects the title option', async () => {
        const html = await pageOfAsync('x', 'y', { title: 'My Doc' });

        expect(html).toContain('<title>My Doc &mdash; diff</title>');
        expect(html).toContain('<h1 class="md-title">My Doc</h1>');
    });

    it('honours changesOnly by omitting the unchanged body', async () => {
        const original = '# A\n\nUnchanged.\n\nFirst.\n';
        const modified = '# A\n\nUnchanged.\n\nFirst edited.\n';
        const html = await pageOfAsync(original, modified, { changesOnly: true });

        expect(html).not.toContain('Unchanged.');
        expect(html).toContain('Changes (');
    });
});

describe('renderDiffHtmlAsync — hard line breaks', () => {
    it('renders a hard break as a line break and any other line break as a space', async () => {
        const source = 'two spaces  \nend one\n\nbackslash\\\nend two\n\nsoft\nend three\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>two spaces<br>end one</p>');
        expect(html).toContain('<p>backslash<br>end two</p>');
        expect(html).toContain('<p>soft end three</p>');
    });

    it('marks a hard break added to a paragraph as a change', async () => {
        const html = await pageOfAsync('line one\nline two\n', 'line one  \nline two\n');

        expect(html).toContain('Changes (1)');
        expect(html).toContain('<p id="chg1">line one<del> </del><ins><br></ins>line two</p>');
    });

    it('marks a hard break removed from a paragraph as a change', async () => {
        const html = await pageOfAsync('line one\\\nline two\n', 'line one\nline two\n');

        expect(html).toContain('Changes (1)');
        expect(html).toContain('<p id="chg1">line one<del><br></del><ins> </ins>line two</p>');
    });
});

describe('renderDiffHtmlAsync — code spans', () => {
    it('renders asterisks, underscores and link syntax inside a code span as they are', async () => {
        const source = 'Stars `a*b*c`, link `[x](y)` and underscores `_x_`.\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>Stars <code>a*b*c</code>, link <code>[x](y)</code> and underscores <code>_x_</code>.</p>');
    });

    it('renders emphasis next to a code span, and around one', async () => {
        const source = 'Code `a*b` then *real* emphasis and **bold `code`** too.\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>Code <code>a*b</code> then <em>real</em> emphasis and <strong>bold <code>code</code></strong> too.</p>');
    });

    it('keeps a line break inside a code span out of it', async () => {
        const source = 'Run `one  \ntwo` now.\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>Run <code>one\ntwo</code> now.</p>');
    });

    it('renders a changed code span as code on both sides', async () => {
        const html = await pageOfAsync('Use `a*b*c` here.\n', 'Use `a*b*d` here.\n');

        expect(html).toContain('<p id="chg1">Use <del><code>a*b*c</code></del><ins><code>a*b*d</code></ins> here.</p>');
    });

    it('keeps word-level marks inside the code span they change', async () => {
        const html = await pageOfAsync('Run `npm run build` first.\n', 'Run `npm run test` first.\n');

        expect(html).toContain('<p id="chg1">Run <code>npm run <del>build</del><ins>test</ins></code> first.</p>');
    });

    it('keeps the text after a changed code span outside it, on both sides', async () => {
        const html = await pageOfAsync('Then run `npm run build`.\n', 'Then run `npm run test`.\n');

        expect(html).toContain('<p id="chg1">Then run <code>npm run <del>build</del><ins>test</ins></code><del>.</del><ins>.</ins></p>');
    });

    it('keeps asterisks literal around word-level marks inside a code span', async () => {
        const html = await pageOfAsync('Set `x * y` and *z* now.\n', 'Set `x * w` and *z* now.\n');

        expect(html).toContain('<p id="chg1">Set <code>x * <del>y</del><ins>w</ins></code> and <em>z</em> now.</p>');
    });

    it('keeps word-level marks inside a code span in a table cell', async () => {
        const original = '| Command |\n| --- |\n| `npm run build` |\n';
        const modified = '| Command |\n| --- |\n| `npm run test` |\n';
        const html = await pageOfAsync(original, modified);

        expect(html).toContain('<td><code>npm run <del>build</del><ins>test</ins></code></td>');
    });
});

describe('renderDiffHtmlAsync — links and pictures', () => {
    const happy = new HappyWindow();

    afterAll(async () => {
        await happy.happyDOM.close();
    });

    // The page as a browser parses it, without its scripts, which never run here.
    const parsePage = (html: string): Document => {
        const parser = new happy.DOMParser();

        return parser.parseFromString(html.replace(/<script>[^]*?<\/script>/g, ''), 'text/html') as unknown as Document;
    };

    // Every attribute of the page, as a browser reads it once its entities are decoded.
    const attributesOf = (document: Document): Array<{ element: string; name: string; value: string }> => {
        return [...document.querySelectorAll('*')].flatMap((element) => [...element.attributes].map((attribute) => ({
            element: element.localName,
            name: attribute.name,
            value: attribute.value,
        })));
    };

    // The scheme a browser reads in an address: tabs and newlines anywhere go, and so do controls and spaces before it.
    const schemeOf = (address: string): string | null => {
        const cleaned = address.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '');

        return /^([a-z][a-z0-9+.-]*):/i.exec(cleaned)?.[1]?.toLowerCase() ?? null;
    };

    // The addresses of the page's links, and those of them a click would follow to something other than a page.
    const unsafeAddressesOf = (document: Document): string[] => {
        return attributesOf(document)
            .filter((attribute) => attribute.name === 'href' || attribute.name === 'src')
            .filter((attribute) => {
                const scheme = schemeOf(attribute.value);

                if (attribute.name === 'src') {
                    return !/^data:image\//i.test(attribute.value);
                }

                return scheme != null && !['http', 'https', 'mailto', 'tel'].includes(scheme);
            })
            .map((attribute) => `${attribute.element} ${attribute.name}=${attribute.value}`);
    };

    const handlersOf = (document: Document): string[] => {
        return attributesOf(document)
            .filter((attribute) => attribute.name.startsWith('on'))
            .map((attribute) => `${attribute.element} ${attribute.name}=${attribute.value}`);
    };

    it('escapes the quotes in a link\'s address and title, so neither can add an attribute', async () => {
        const source = [
            '[double](a" onmouseover="window.__pwned=1)',
            '',
            '[single](a\' onmouseover=\'window.__pwned=1)',
            '',
            '[titled](https://example.com "Say "hi" onclick="window.__pwned=1")',
            '',
        ].join('\n');
        const html = await pageOfAsync(source, source);
        const document = parsePage(html);

        expect(html).toContain('<p><a href="a&quot; onmouseover=&quot;window.__pwned=1">double</a></p>');
        expect(html).toContain('<p><a href="a&#39; onmouseover=&#39;window.__pwned=1">single</a></p>');
        expect(html).toContain('<p><a href="https://example.com" title="Say &quot;hi&quot; onclick=&quot;window.__pwned=1">titled</a></p>');
        expect(handlersOf(document)).toEqual([]);
        expect([...document.querySelectorAll('.md-body a')].map((link) => link.getAttribute('href'))).toEqual([
            'a" onmouseover="window.__pwned=1',
            'a\' onmouseover=\'window.__pwned=1',
            'https://example.com',
        ]);
    });

    it('keeps the text of a javascript: or vbscript: link, with no link, in any case, with tabs, spaces or controls', async () => {
        const source = [
            '[plain](javascript:window.__pwned=1)',
            '',
            '[call](javascript:alert(1))',
            '',
            '[mixed](JaVaScRiPt:window.__pwned=1)',
            '',
            '[spaced](   javascript:window.__pwned=1)',
            '',
            '[control](\u0001\u001fjavascript:window.__pwned=1)',
            '',
            '[basic](vbscript:msgbox)',
            '',
            // A table cell keeps its tabs, where a paragraph reads one as a space.
            '| Link |',
            '| --- |',
            '| [tab](java\tscript:window.__pwned=1) |',
            '| [line](java\rscript:window.__pwned=1) |',
            '',
        ].join('\n');
        const html = await pageOfAsync(source, source);
        const document = parsePage(html);

        for (const text of ['plain', 'mixed', 'spaced', 'control', 'basic']) {
            expect(html).toContain(`<p>${text}</p>`);
        }

        expect(html).toContain('<td>tab</td>');
        expect(html).toContain('<td>line</td>');
        expect(html).toContain('<p>call)</p>');
        expect(document.querySelectorAll('.md-body a')).toHaveLength(0);
        expect(unsafeAddressesOf(document)).toEqual([]);
        expect(html.toLowerCase()).not.toMatch(/(href|src)="\s*java/);
    });

    it('keeps the text of a data:, file: or blob: link, with no link', async () => {
        const source = [
            '[page](data:text/html;base64,PHNjcmlwdD53aW5kb3cuX19wd25lZD0xPC9zY3JpcHQ+)',
            '',
            '[upper](DATA:text/html,hi)',
            '',
            '[drawing](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)',
            '',
            '[disk](file:///C:/Windows/win.ini)',
            '',
            '[memory](blob:null/1)',
            '',
        ].join('\n');
        const html = await pageOfAsync(source, source);
        const document = parsePage(html);

        for (const text of ['page', 'upper', 'drawing', 'disk', 'memory']) {
            expect(html).toContain(`<p>${text}</p>`);
        }

        expect(document.querySelectorAll('.md-body a')).toHaveLength(0);
        expect(unsafeAddressesOf(document)).toEqual([]);
    });

    it('keeps a link that reaches another machine by its path, such as //host or \\\\host, as text', async () => {
        const source = '[share](//attacker.example/share) and [unc](\\\\attacker.example\\share)\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>share and unc</p>');
    });

    it('keeps web, mail and phone links, relative paths and #fragments as links', async () => {
        const source = [
            '[web](https://example.com/search?q=a&b=c)',
            '',
            '[plain web](http://example.com)',
            '',
            '[upper](HTTPS://EXAMPLE.COM)',
            '',
            '[mail](mailto:ada@example.com)',
            '',
            '[phone](tel:+302101234567)',
            '',
            '[guide](docs/guide.md)',
            '',
            '[parent](../README.md)',
            '',
            '[setup](#setup)',
            '',
            '[angle](<docs/my guide.md>)',
            '',
            '[titled](https://example.com \'Example site\')',
            '',
        ].join('\n');
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p><a href="https://example.com/search?q=a&amp;b=c">web</a></p>');
        expect(html).toContain('<p><a href="http://example.com">plain web</a></p>');
        expect(html).toContain('<p><a href="HTTPS://EXAMPLE.COM">upper</a></p>');
        expect(html).toContain('<p><a href="mailto:ada@example.com">mail</a></p>');
        expect(html).toContain('<p><a href="tel:+302101234567">phone</a></p>');
        expect(html).toContain('<p><a href="docs/guide.md">guide</a></p>');
        expect(html).toContain('<p><a href="../README.md">parent</a></p>');
        expect(html).toContain('<p><a href="#setup">setup</a></p>');
        expect(html).toContain('<p><a href="docs/my guide.md">angle</a></p>');
        expect(html).toContain('<p><a href="https://example.com" title="Example site">titled</a></p>');
    });

    it('renders emphasis and code in a link\'s text, and leaves the asterisks of its address alone', async () => {
        const source = 'See [**bold** and `code`](https://example.com/a*b*c) now.\n';
        const html = await pageOfAsync(source, source);

        expect(html).toContain('<p>See <a href="https://example.com/a*b*c"><strong>bold</strong> and <code>code</code></a> now.</p>');
    });

    it('keeps a link in a changed paragraph, and drops a javascript: one there too', async () => {
        const html = await pageOfAsync(
            'Read [the guide](docs/guide.md) and [this](javascript:window.__pwned=1) first.\n',
            'Read [the guide](docs/guide.md) and [this](javascript:window.__pwned=1) twice.\n',
        );
        const document = parsePage(html);

        expect(html).toContain('<p id="chg1">Read <a href="docs/guide.md">the guide</a> and this <del>first.</del><ins>twice.</ins></p>');
        expect(unsafeAddressesOf(document)).toEqual([]);
    });

    it('draws no picture from Markdown: an image keeps the link rules, and a diagram is the only picture', async () => {
        const source = [
            '![chart](https://example.com/chart.png)',
            '',
            '![local](images/chart.png)',
            '',
            '![script](javascript:window.__pwned=1)',
            '',
            '![page](data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=)',
            '',
            '![inline](data:image/png;base64,iVBORw0KGgo=)',
            '',
            '![alt" onerror="window.__pwned=1](pic.png)',
            '',
            '```mermaid',
            'graph TD',
            '  A --> B',
            '```',
            '',
        ].join('\n');
        const renderMermaid: MermaidRenderer = async () => '<svg xmlns="http://www.w3.org/2000/svg" style="max-width: 40px;"></svg>';
        const { html } = await renderDiffHtmlAsync(diffOf(source, source), { renderMermaid });
        const document = parsePage(html);

        expect(html).toContain('<p>!<a href="https://example.com/chart.png">chart</a></p>');
        expect(html).toContain('<p>!<a href="images/chart.png">local</a></p>');
        expect(html).toContain('<p>!script</p>');
        expect(html).toContain('<p>!page</p>');
        expect(html).toContain('<p>!inline</p>');
        expect(html).toContain('<p>!<a href="pic.png">alt" onerror="window.__pwned=1</a></p>');
        expect([...document.querySelectorAll('img')].map((image) => image.getAttribute('src')?.slice(0, 26))).toEqual(['data:image/svg+xml;base64,']);
        expect(handlersOf(document)).toEqual([]);
        expect(unsafeAddressesOf(document)).toEqual([]);
    });
});
