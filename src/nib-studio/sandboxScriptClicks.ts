import { LINK_SELECTOR } from '../common/html/linkTitles.js';

// Takes a click on a link once the page's own handlers have had it: true when the link is the studio's to follow,
// so the browser must not follow it.
export type LinkClickHandler = (event: Event, link: Element) => boolean;

type ElementTypeName = 'HTMLElement' | 'HTMLAnchorElement' | 'HTMLAreaElement';

type ElementTypes = Partial<Readonly<Record<ElementTypeName, { readonly prototype: object }>>>;

type Dispatch = (this: EventTarget, event: Event) => boolean;

// The window hears of a click on a link in the document, but not of a click a script makes on a link outside it,
// such as a download link it builds and clicks without ever adding it to the page; the browser still follows that link.
// So the page's `click()` and `dispatchEvent` hand such a click to `onLinkClick`, after the handlers the link has.
// A click event a script makes that can't be cancelled, as `new MouseEvent('click')` makes, is handed over
// even in the document, and its link loses its address while the browser would follow it, then gets it back.
export function watchScriptLinkClicks(page: Window, onLinkClick: LinkClickHandler): void {
    const types = page as unknown as ElementTypes;
    const elementPrototype = types.HTMLElement?.prototype as HTMLElement | undefined;

    if (elementPrototype == null) {
        return;
    }

    // Elements whose `click()` is running, and click events already watched: a DOM may dispatch a `click()`
    // through `dispatchEvent`, and a link's own `dispatchEvent` may hand its event to the one it inherits.
    const clicking = new WeakSet<EventTarget>();
    const watching = new WeakSet<Event>();

    // Runs a click on `target`, listening last on the node it ends at.
    const watch = <T>(target: Element, bubbles: boolean, run: () => T): T => {
        const link = bubbles ? target.closest(LINK_SELECTOR) : target.matches(LINK_SELECTOR) ? target : null;

        if (link == null) {
            return run();
        }

        const last = bubbles ? target.getRootNode() : target;
        let address: string | null = null;
        const listener = (event: Event): void => {
            last.removeEventListener('click', listener);

            if (onLinkClick(event, link) && !event.cancelable) {
                address = link.getAttribute('href');
                link.removeAttribute('href');
            }
        };
        last.addEventListener('click', listener);

        try {
            return run();
        }
        finally {
            last.removeEventListener('click', listener);

            if (address != null) {
                link.setAttribute('href', address);
            }
        }
    };

    const click = elementPrototype.click;
    define(elementPrototype, 'click', function clickElement(this: HTMLElement): void {
        if (this.isConnected) {
            click.call(this);

            return;
        }

        clicking.add(this);

        try {
            watch(this, true, () => click.call(this));
        }
        finally {
            clicking.delete(this);
        }
    });

    for (const prototype of dispatchingPrototypes(types)) {
        const dispatchEvent = (prototype as { readonly dispatchEvent: Dispatch }).dispatchEvent;
        define(prototype, 'dispatchEvent', function dispatchClick(this: EventTarget, event: Event): boolean {
            if (
                event?.type !== 'click'
                || watching.has(event)
                || clicking.has(this)
                || !isElement(this)
                || reachesWindow(this, event)
            ) {
                return dispatchEvent.call(this, event);
            }

            watching.add(event);

            return watch(this, event.bubbles, () => dispatchEvent.call(this, event));
        });
    }
}

// The prototypes with a `dispatchEvent` of their own that a link's click goes through:
// the one elements inherit, `EventTarget`'s in Chrome, and any a link has itself.
function dispatchingPrototypes(types: ElementTypes): object[] {
    const inherited = ownerOf(types.HTMLElement?.prototype ?? null, 'dispatchEvent');
    const own = [types.HTMLAnchorElement, types.HTMLAreaElement]
        .map((type) => type?.prototype)
        .filter((prototype) => prototype != null && Object.hasOwn(prototype, 'dispatchEvent'));

    return [...new Set([inherited, ...own])].filter((prototype) => prototype != null);
}

function ownerOf(prototype: object | null, name: string): object | null {
    let current = prototype;

    while (current != null && !Object.hasOwn(current, name)) {
        current = Object.getPrototypeOf(current) as object | null;
    }

    return current;
}

function define(prototype: object, name: string, value: unknown): void {
    Object.defineProperty(prototype, name, { configurable: true, enumerable: true, writable: true, value });
}

// Whether the window hears of a click on `target` and can stop the browser following its link.
function reachesWindow(target: Element, event: Event): boolean {
    const isInDocument = target.isConnected && (event.composed || target.getRootNode() === target.ownerDocument);

    return event.bubbles && event.cancelable && isInDocument;
}

function isElement(target: EventTarget): target is Element {
    const element = target as Partial<Element>;

    return typeof element.closest === 'function' && typeof element.getRootNode === 'function';
}
