import { Window as HappyWindow } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { watchScriptLinkClicks, type LinkClickHandler } from './sandboxScriptClicks.js';

let happy: HappyWindow;
let page: Window;
let onLinkClick: Mock<LinkClickHandler>;

beforeEach(() => {
    happy = new HappyWindow({ url: 'chrome-extension://nib/nib-studio/sandbox.html' });
    page = happy as unknown as Window;
    onLinkClick = vi.fn<LinkClickHandler>((event) => {
        event.preventDefault();

        return true;
    });
    watchScriptLinkClicks(page, onLinkClick);
});

afterEach(async () => {
    await happy.happyDOM.close();
});

function link(href: string): HTMLAnchorElement {
    const element = page.document.createElement('a');
    element.setAttribute('href', href);

    return element;
}

function clickEvent(init: { readonly bubbles?: boolean; readonly cancelable?: boolean } = {}): Event {
    return new happy.MouseEvent('click', init) as unknown as Event;
}

describe('watchScriptLinkClicks', () => {
    it('hands over a script\'s click on a link outside the document, after the link\'s own handlers', () => {
        const order: string[] = [];
        const outside = link('blob:null/1');
        outside.addEventListener('click', () => order.push('page'));
        onLinkClick.mockImplementation(() => {
            order.push('studio');

            return true;
        });

        outside.click();

        expect(order).toEqual(['page', 'studio']);
        expect(onLinkClick.mock.calls[0]?.[1]).toBe(outside);
    });

    it('finds the link around the element a bubbling click starts at, outside the document', () => {
        const outside = link('report.csv');
        const label = page.document.createElement('span');
        outside.append(label);

        label.dispatchEvent(clickEvent({ bubbles: true, cancelable: true }));

        expect(onLinkClick.mock.calls[0]?.[1]).toBe(outside);
    });

    it('leaves the clicks the window hears of to the window, and clicks on anything but a link alone', () => {
        const inside = link('report.csv');
        page.document.body.append(inside);
        const button = page.document.createElement('button');

        inside.click();
        inside.dispatchEvent(clickEvent({ bubbles: true, cancelable: true }));
        button.click();
        link('report.csv').dispatchEvent(new happy.Event('focus') as unknown as Event);

        expect(onLinkClick).not.toHaveBeenCalled();
    });

    it('takes a taken link\'s address away while the browser would follow a click that can\'t be cancelled, then puts it back', () => {
        const outside = link('blob:null/1');
        const removeAttribute = vi.spyOn(outside, 'removeAttribute');
        const setAttribute = vi.spyOn(outside, 'setAttribute');

        const event = clickEvent();
        outside.dispatchEvent(event);

        expect(event.cancelable).toBe(false);
        expect(onLinkClick).toHaveBeenCalledTimes(1);
        expect(removeAttribute).toHaveBeenCalledWith('href');
        expect(setAttribute).toHaveBeenCalledWith('href', 'blob:null/1');
        expect(outside.getAttribute('href')).toBe('blob:null/1');
    });

    it('leaves a link\'s address alone when the studio doesn\'t take its click', () => {
        const outside = link('#top');
        let addressAfter: string | null = 'unread';
        onLinkClick.mockImplementation(() => {
            addressAfter = outside.getAttribute('href');

            return false;
        });

        outside.dispatchEvent(clickEvent());

        expect(addressAfter).toBe('#top');
        expect(outside.getAttribute('href')).toBe('#top');
    });

    it('hands over each script click once, however many prototypes its dispatch goes through', () => {
        const outside = link('blob:null/1');

        outside.click();
        outside.dispatchEvent(clickEvent({ bubbles: true }));
        outside.dispatchEvent(clickEvent());

        expect(onLinkClick).toHaveBeenCalledTimes(3);
    });

    it('does nothing for a window with no DOM of its own', () => {
        expect(() => watchScriptLinkClicks({} as Window, onLinkClick)).not.toThrow();
    });
});
