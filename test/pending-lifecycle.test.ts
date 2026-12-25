import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { Renderer } from '../src/index';

describe('pending lifecycle', () => {
  let window: Window;
  let previous: Record<string, unknown>;

  beforeEach(() => {
    window = new Window();
    previous = {};
    for (const name of ['window', 'document', 'HTMLElement', 'HTMLDivElement', 'HTMLParagraphElement', 'Node', 'Element', 'MutationObserver', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia']) {
      previous[name] = (globalThis as Record<string, unknown>)[name];
    }
    Object.assign(globalThis, {
      window,
      document: window.document,
      HTMLElement: window.HTMLElement,
      HTMLDivElement: window.HTMLDivElement,
      HTMLParagraphElement: window.HTMLParagraphElement,
      Node: window.Node,
      Element: window.Element,
      MutationObserver: window.MutationObserver,
      ResizeObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 0),
      cancelAnimationFrame: (id: number) => clearTimeout(id),
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    });
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete (globalThis as Record<string, unknown>)[name];
      else (globalThis as Record<string, unknown>)[name] = value;
    }
  });

  it('destroys the persistent pending node when a fence closes before trailing content', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let pendingDestroyed = 0;
    const renderer = new Renderer(host, {
      components: {
        fixture: { awaitComplete: true, mount() {} },
      },
      onPending(target) {
        target.innerHTML = '<span class="pending-marker"></span>';
        return { destroy: () => { pendingDestroyed++; } };
      },
    });

    renderer.setContent('```fixture\nwaiting');
    expect(host.querySelector('.md-pending')).not.toBeNull();

    renderer.appendContent('\n```\n\nnext element');

    expect(host.querySelector('.md-pending')).toBeNull();
    expect(host.textContent).toContain('next element');
    expect(pendingDestroyed).toBe(1);
    renderer.destroy();
  });
});
