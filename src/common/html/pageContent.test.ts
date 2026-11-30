import { describe, expect, it } from 'vitest';
import {
    extensionForMimeType,
    isContentAddress,
    isPictureType,
    mimeEssence,
    PAGE_CONTENT_MAX_BYTES,
    PAGE_CONTENT_MAX_LABEL,
    pageWindowKind,
    sanitiseDownloadName,
} from './pageContent.js';

describe('pageWindowKind', () => {
    it('takes blob: and data: addresses as content the page holds, whatever their case or the spaces around them', () => {
        expect(pageWindowKind('blob:null/b7471c75-7f1e-4c39-9d0e-3c2a1b0f9e11')).toBe('content');
        expect(pageWindowKind('data:image/svg+xml;base64,PHN2Zz4=')).toBe('content');
        expect(pageWindowKind('  DATA:text/html,<p>Hi</p>\n')).toBe('content');
        expect(pageWindowKind('bl\tob:null/1')).toBe('content');
    });

    it('takes web, mailto: and tel: addresses, and addresses with no scheme, as links', () => {
        for (const address of [
            'https://example.com/',
            'HTTP://example.com/',
            'mailto:ana@example.com',
            'tel:+302100000000',
            'report.html',
            '../data/users.csv',
            '/notes.md',
            '//example.com/page',
            '#results',
        ]) {
            expect(pageWindowKind(address)).toBe('link');
        }
    });

    it('opens nothing for no address, about:blank, a javascript: address or any other scheme', () => {
        for (const address of [
            '',
            '   ',
            'about:blank',
            'javascript:alert(1)',
            ' java\nscript:void(0)',
            'file:///C:/Windows/win.ini',
            'C:\\Windows\\win.ini',
            'chrome-extension://abc/nib-studio/index.html',
            'chrome://settings',
            'ftp://example.com/file',
            'view-source:https://example.com/',
        ]) {
            expect(pageWindowKind(address)).toBe('none');
        }
    });
});

describe('isContentAddress', () => {
    it('is true for blob: and data: addresses only', () => {
        expect(isContentAddress('blob:null/1')).toBe(true);
        expect(isContentAddress(' data:text/csv,a,b')).toBe(true);
        expect(isContentAddress('https://example.com/data:')).toBe(false);
        expect(isContentAddress('report.csv')).toBe(false);
    });
});

describe('mimeEssence and isPictureType', () => {
    it('reads a type in lower case without its parameters', () => {
        expect(mimeEssence(' Text/HTML; charset=UTF-8')).toBe('text/html');
        expect(mimeEssence('')).toBe('');
    });

    it('tells pictures by their type, SVG included', () => {
        expect(isPictureType('image/png')).toBe(true);
        expect(isPictureType('IMAGE/SVG+XML')).toBe(true);
        expect(isPictureType('text/html')).toBe(false);
        expect(isPictureType('')).toBe(false);
    });
});

describe('extensionForMimeType', () => {
    it('gives the usual extension of a type, ignoring case and parameters', () => {
        expect(extensionForMimeType('text/html; charset=utf-8')).toBe('html');
        expect(extensionForMimeType('TEXT/CSV')).toBe('csv');
        expect(extensionForMimeType('application/pdf')).toBe('pdf');
        expect(extensionForMimeType('application/json')).toBe('json');
        expect(extensionForMimeType('text/plain')).toBe('txt');
        expect(extensionForMimeType('image/jpeg')).toBe('jpg');
        expect(extensionForMimeType('image/svg+xml')).toBe('svg');
    });

    it('reads JSON and XML kinds by their suffix, and any other text as plain text', () => {
        expect(extensionForMimeType('application/ld+json')).toBe('json');
        expect(extensionForMimeType('application/rss+xml')).toBe('xml');
        expect(extensionForMimeType('text/x-log')).toBe('txt');
        expect(extensionForMimeType('image/heic')).toBe('heic');
    });

    it('gives none for a type with no extension of its own, or no type, and never takes an extension from a picture type\'s name', () => {
        expect(extensionForMimeType('application/octet-stream')).toBeNull();
        expect(extensionForMimeType('image/x.weird+thing')).toBeNull();
        expect(extensionForMimeType('image/exe')).toBeNull();
        expect(extensionForMimeType('')).toBeNull();
    });
});

describe('sanitiseDownloadName', () => {
    it('keeps a plain name as the page gave it', () => {
        expect(sanitiseDownloadName('report.csv', 'text/csv')).toBe('report.csv');
        expect(sanitiseDownloadName('Résumé 2026.pdf', 'application/pdf')).toBe('Résumé 2026.pdf');
    });

    it('keeps only the last part of a path, so the download lands in no other folder', () => {
        expect(sanitiseDownloadName('../../secrets/report.csv', 'text/csv')).toBe('report.csv');
        expect(sanitiseDownloadName('C:\\Windows\\System32\\evil.bat', '')).toBe('evil.bat');
    });

    it('takes out control and direction characters and replaces the characters Windows refuses', () => {
        expect(sanitiseDownloadName('rep\u0000ort\n.csv', 'text/csv')).toBe('report.csv');
        expect(sanitiseDownloadName('invoice\u202Etxt.exe', '')).toBe('invoicetxt.exe');
        expect(sanitiseDownloadName('a<b>:c"d|e?f*.txt', 'text/plain')).toBe('a_b__c_d_e_f_.txt');
    });

    it('drops leading dots, trailing dots and spaces, and guards the names Windows keeps for devices', () => {
        expect(sanitiseDownloadName('  ..hidden.txt. . ', 'text/plain')).toBe('hidden.txt');
        expect(sanitiseDownloadName('CON.txt', 'text/plain')).toBe('_CON.txt');
        expect(sanitiseDownloadName('lpt1', '')).toBe('_lpt1');
    });

    it('names an unnamed download after its type, and gives a name with no extension its type\'s', () => {
        expect(sanitiseDownloadName('', 'text/csv')).toBe('download.csv');
        expect(sanitiseDownloadName('...', '')).toBe('download');
        expect(sanitiseDownloadName('report', 'text/csv; charset=utf-8')).toBe('report.csv');
        expect(sanitiseDownloadName('report', 'application/octet-stream')).toBe('report');
    });

    it('shortens a long name, keeping its extension', () => {
        const name = sanitiseDownloadName(`${'a'.repeat(300)}.csv`, 'text/csv');

        expect(name).toHaveLength(200);
        expect(name.endsWith('a.csv')).toBe(true);
    });
});

describe('PAGE_CONTENT_MAX_BYTES', () => {
    it('is 25 MB, as its label says', () => {
        expect(PAGE_CONTENT_MAX_BYTES).toBe(25 * 1024 * 1024);
        expect(PAGE_CONTENT_MAX_LABEL).toBe('25 MB');
    });
});
