// @vitest-environment happy-dom

import { describe, expect, it, vi, type Mock } from 'vitest';
import { createPictureZoom, PICTURE_ZOOM } from './pictureZoom.js';

interface ZoomFixture {
    readonly body: HTMLElement;
    readonly image: HTMLImageElement;
    readonly onZoom: Mock<(isZoomed: boolean) => void>;
}

// A body of 800 by 600 pixels inside 16 pixels of padding, holding a picture whose box follows its width,
// in the shape of a 400 by 200 picture, at 16 pixels from the left and 216 from the top.
function zoomFixture(): ZoomFixture {
    const body = document.createElement('div');
    body.style.padding = '16px';
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 832 });
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 632 });
    const image = document.createElement('img');
    body.append(image);
    document.body.append(body);
    image.getBoundingClientRect = () => {
        const width = Number.parseFloat(image.style.width) || 0;

        return { left: 16, top: 216, width, height: width / 2, right: 16 + width, bottom: 216 + width / 2, x: 16, y: 216, toJSON: () => ({}) };
    };
    const onZoom = vi.fn<(isZoomed: boolean) => void>();

    return { body, image, onZoom };
}

describe('createPictureZoom', () => {
    it('zooms 2.5 times, as Enlarge does on the exported diff page', () => {
        expect(PICTURE_ZOOM).toBe(2.5);
    });

    it('fits the picture to its box, keeping its shape, and scrolls back to the start', () => {
        const { body, image, onZoom } = zoomFixture();
        body.scrollLeft = 30;
        const zoom = createPictureZoom({ window, body, image, size: { width: 400, height: 200 }, onZoom });

        zoom.fit();

        expect(image.style.width).toBe('800px');
        expect(body.scrollLeft).toBe(0);
        expect(zoom.isZoomed()).toBe(false);
    });

    it('fits a tall picture by its height', () => {
        const { body, image, onZoom } = zoomFixture();
        const zoom = createPictureZoom({ window, body, image, size: { width: 100, height: 400 }, onZoom });

        zoom.fit();

        expect(image.style.width).toBe('150px');
    });

    it('zooms in 2.5 times around the pointer on a toggle, and fits the picture again on the next', () => {
        const { body, image, onZoom } = zoomFixture();
        const zoom = createPictureZoom({ window, body, image, size: { width: 400, height: 200 }, onZoom });
        zoom.fit();

        // The pointer at the picture's middle stays over its middle once it is 2000 pixels wide.
        zoom.toggle({ clientX: 416, clientY: 416 });

        expect(image.style.width).toBe('2000px');
        expect(zoom.isZoomed()).toBe(true);
        expect(onZoom).toHaveBeenLastCalledWith(true);
        expect(body.scrollLeft).toBe(600);

        zoom.toggle({ clientX: 10, clientY: 10 });

        expect(image.style.width).toBe('800px');
        expect(zoom.isZoomed()).toBe(false);
        expect(onZoom).toHaveBeenLastCalledWith(false);
    });

    it('leaves the picture as it is when its box has no size yet', () => {
        const { body, image, onZoom } = zoomFixture();
        Object.defineProperty(body, 'clientWidth', { configurable: true, value: 0 });
        Object.defineProperty(body, 'clientHeight', { configurable: true, value: 0 });
        image.style.width = '40px';
        const zoom = createPictureZoom({ window, body, image, size: { width: 400, height: 200 }, onZoom });

        zoom.fit();

        expect(image.style.width).toBe('40px');
    });
});
