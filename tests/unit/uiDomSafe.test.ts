// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { el } from '../../src/ui/domSafe.ts';
import { paginateDialogue } from '../../src/ui/DialogueBox.ts';

describe('domSafe & DialogueBox pagination', () => {
  it('neutralizes HTML tags and strips inline event attributes in DOM helpers', () => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const node = el('div', {
      text: payload,
      attrs: {
        onclick: 'alert(1)',
        'data-safe': 'ok',
      },
    });
    expect(node.textContent).toBe(payload);
    expect(node.querySelector('img')).toBeNull();
    expect(node.hasAttribute('onclick')).toBe(false);
    expect(node.getAttribute('data-safe')).toBe('ok');
  });

  it('paginates long FireRed dialogue cleanly along word boundaries', () => {
    const msg =
      'Welcome back to the Forest Glade! Every tiny step you take today helps flowers bloom across your cozy pixel island.';
    const pages = paginateDialogue(msg, 48);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(48);
    }
    expect(pages.join(' ')).toBe(msg);
  });
});
