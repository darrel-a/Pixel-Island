import { el } from './domSafe.ts';

const PAGE_CHAR_LIMIT = 96;

/**
 * Paginate text cleanly by word boundaries so dialogue never overflows FireRed boxes.
 */
export function paginateDialogue(message: string, maxChars = PAGE_CHAR_LIMIT): string[] {
  const clean = message.trim().replace(/\s+/g, ' ');
  if (!clean) {
    return [''];
  }
  const words = clean.split(' ');
  const pages: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) {
        pages.push(current);
      }
      current = word.length > maxChars ? word.slice(0, maxChars) : word;
    }
  }
  if (current) {
    pages.push(current);
  }
  return pages;
}

export class DialogueBox {
  readonly root: HTMLButtonElement;
  private readonly speakerEl: HTMLElement;
  private readonly pageInfoEl: HTMLElement;
  private readonly textEl: HTMLParagraphElement;
  private readonly cursorEl: HTMLElement;

  private pages: string[] = ['Welcome to Island Pets!'];
  private pageIdx = 0;
  private revealedLen = 0;
  private lastTickMs = 0;
  private reducedMotion = false;

  constructor(onAdvance?: () => void) {
    this.speakerEl = el('span', { text: 'Pip Fox' });
    this.pageInfoEl = el('span', { className: 'muted-note', text: '' });
    const header = el('div', {
      className: 'dialogue-speaker',
      children: [this.speakerEl, this.pageInfoEl],
    });
    this.textEl = el('p', { className: 'dialogue-text', text: '' });
    this.cursorEl = el('span', { className: 'dialogue-cursor', text: '▼' });

    this.root = el('button', {
      className: 'firered-panel dialogue-box',
      attrs: { type: 'button', 'aria-label': 'Pet dialogue box' },
      children: [header, this.textEl, this.cursorEl],
    });

    this.root.addEventListener('click', () => {
      onAdvance?.();
      this.handleTap();
    });
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) {
      this.revealCurrentPage();
    }
  }

  say(speaker: string, message: string, nowMs = performance.now()): void {
    this.speakerEl.textContent = speaker;
    this.pages = paginateDialogue(message);
    this.pageIdx = 0;
    this.lastTickMs = nowMs;
    if (this.reducedMotion) {
      this.revealCurrentPage();
    } else {
      this.revealedLen = 0;
      this.renderText();
    }
  }

  tick(nowMs: number): void {
    const full = this.pages[this.pageIdx] ?? '';
    if (this.reducedMotion) {
      if (this.revealedLen < full.length) {
        this.revealCurrentPage();
      }
      return;
    }
    if (this.revealedLen >= full.length) {
      return;
    }
    const charsToAdd = Math.floor((nowMs - this.lastTickMs) / 24);
    if (charsToAdd > 0) {
      this.revealedLen = Math.min(full.length, this.revealedLen + charsToAdd);
      this.lastTickMs = nowMs;
      this.renderText();
    }
  }

  private handleTap(): void {
    const full = this.pages[this.pageIdx] ?? '';
    if (this.revealedLen < full.length) {
      this.revealCurrentPage();
      return;
    }
    if (this.pageIdx + 1 < this.pages.length) {
      this.pageIdx += 1;
      this.revealedLen = this.reducedMotion
        ? (this.pages[this.pageIdx] ?? '').length
        : 0;
      this.lastTickMs = performance.now();
      this.renderText();
    }
  }

  private revealCurrentPage(): void {
    this.revealedLen = (this.pages[this.pageIdx] ?? '').length;
    this.renderText();
  }

  private renderText(): void {
    const full = this.pages[this.pageIdx] ?? '';
    this.textEl.textContent = full.slice(0, this.revealedLen);
    this.pageInfoEl.textContent =
      this.pages.length > 1 ? `${this.pageIdx + 1}/${this.pages.length}` : '';
    const hasMore =
      this.revealedLen < full.length || this.pageIdx + 1 < this.pages.length;
    this.cursorEl.style.visibility = hasMore ? 'visible' : 'hidden';
  }
}
