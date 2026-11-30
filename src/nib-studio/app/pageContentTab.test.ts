import { describe, expect, it } from 'vitest';
import { isPastedTab } from './clipboardPaste.js';
import { pageContentTabAsync, pageContentTabName } from './pageContentTab.js';
import { externalTabPath } from './store.js';

const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n');

describe('pageContentTabName', () => {
    it('names content after the page that opened it, with a number and the content\'s extension', () => {
        expect(pageContentTabName('Analysis-Diff.html', 'html', [])).toBe('Analysis-Diff 1.html');
    });

    it('numbers on after the highest open tab of the page\'s name, whatever its extension or case', () => {
        expect(pageContentTabName('Analysis-Diff.html', 'pdf', ['Analysis-Diff.html', 'Analysis-Diff 1.html', 'analysis-diff 3.CSV', 'other 7.txt']))
            .toBe('Analysis-Diff 4.pdf');
    });

    it('names content a numbered tab opens after the page that tab came from', () => {
        expect(pageContentTabName('Analysis-Diff 2.html', 'txt', ['Analysis-Diff.html', 'Analysis-Diff 2.html'])).toBe('Analysis-Diff 3.txt');
    });

    it('reads the page\'s name as it is written, characters a pattern would read otherwise included', () => {
        expect(pageContentTabName('a+b (c).html', 'json', ['a+b (c) 1.json', 'aab (c) 5.json'])).toBe('a+b (c) 2.json');
        expect(pageContentTabName('.html', 'txt', [])).toBe('Page 1.txt');
    });
});

describe('pageContentTabAsync', () => {
    it('holds text content in an unsaved tab, as a paste, which Save writes into the workspace', async () => {
        const tab = await pageContentTabAsync(
            { bytes: new Blob(['<h1>Report</h1>\r\n'], { type: 'text/html' }), mimeType: 'text/html' },
            { id: 7, pageName: 'Analysis-Diff.html', openNames: ['Analysis-Diff.html'] },
        );

        expect(tab).toEqual({
            path: externalTabPath(7, 'Analysis-Diff 1.html'),
            text: '<h1>Report</h1>\n',
            originalText: '',
            lineEnding: '\r\n',
            encoding: 'utf-8',
            dirty: true,
            view: 'editor',
            file: null,
            preview: false,
            external: { handle: null, pasted: true, openedBy: 'Analysis-Diff.html' },
        });
        expect(isPastedTab(tab)).toBe(true);
    });

    it('holds a PDF or a picture as a file of its own, for its preview, with no text', async () => {
        const tab = await pageContentTabAsync(
            { bytes: new Blob([PDF_BYTES], { type: 'application/pdf' }), mimeType: 'application/pdf' },
            { id: 8, pageName: 'report.html', openNames: [] },
        );

        expect(tab.path).toBe(externalTabPath(8, 'report 1.pdf'));
        expect(tab.text).toBe('');
        expect(tab.dirty).toBe(true);
        expect(tab.file?.name).toBe('report 1.pdf');
        expect(tab.file?.type).toBe('application/pdf');
        expect(new Uint8Array(await tab.file!.arrayBuffer())).toEqual(PDF_BYTES);
        expect(isPastedTab(tab)).toBe(true);
    });

    it('names content of no known type by its bytes: text as .txt, anything else as bytes', async () => {
        const text = await pageContentTabAsync(
            { bytes: new Blob(['plain words']), mimeType: '' },
            { id: 9, pageName: 'page.html', openNames: [] },
        );
        const bytes = await pageContentTabAsync(
            { bytes: new Blob([new Uint8Array([0, 1, 2, 3, 0, 0, 255, 254])]), mimeType: 'application/octet-stream' },
            { id: 10, pageName: 'page.html', openNames: [] },
        );

        expect(text.path).toBe(externalTabPath(9, 'page 1.txt'));
        expect(text.text).toBe('plain words');
        expect(bytes.path).toBe(externalTabPath(10, 'page 1.bin'));
        expect(bytes.binary).toBe(true);
        expect(bytes.text).toBe('');
        expect(bytes.file?.size).toBe(8);
    });

    it('keeps a large table as its file, which the table reads on demand', async () => {
        const rows = 'id,name\n' + Array.from({ length: 200_000 }, (_, index) => `${index},row ${index}`).join('\n');
        const tab = await pageContentTabAsync(
            { bytes: new Blob([rows], { type: 'text/csv' }), mimeType: 'text/csv' },
            { id: 11, pageName: 'page.html', openNames: [] },
        );

        expect(tab.large).toBe(true);
        expect(tab.text).toBe('');
        expect(tab.file?.size).toBe(rows.length);
    });
});
