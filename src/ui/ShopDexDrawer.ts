import type { GameAtlases } from '../core/atlas.ts';
import type { GameProgress } from '../core/schema.ts';
import { BIOMES, getBiomeDef, SHOP_ITEMS, SPECIES } from '../data/catalog.ts';
import type { BiomeId } from '../systems/petNeeds.ts';
import { el } from './domSafe.ts';

export interface ShopDexCallbacks {
  onClose: () => void;
  onBuyItem: (itemId: string) => void;
  onUnlockBiome: (biomeId: BiomeId) => void;
  onAdoptSpecies: (speciesId: string) => void;
}

export function renderShopDexDrawer(
  atlases: GameAtlases,
  progress: GameProgress,
  callbacks: ShopDexCallbacks
): HTMLElement {
  const coins = progress.coins;

  const backdrop = el('div', {
    className: 'drawer-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Island shop' },
  });

  const closeBtn = el('button', {
    className: 'px-btn px-btn-compact',
    text: 'Close',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', callbacks.onClose);

  const body = el('div', { className: 'drawer-body' });

  // Food, Toys & Nature Decor (plenty of room right at the top!)
  body.appendChild(el('strong', { text: 'Food, Toys & Nature' }));
  for (const item of SHOP_ITEMS) {
    const ownedDecor = item.kind === 'decor' && progress.decorations.includes(item.id);
    const invCount = progress.inventory[item.id] ?? 0;
    const icon = atlases.createIconCanvas(item.icon, 2);
    const buyBtn = el('button', {
      className: ownedDecor ? 'px-btn' : 'px-btn px-btn-accent',
      text: ownedDecor ? 'Placed' : `Buy (${item.cost})`,
      attrs: {
        type: 'button',
        'data-testid': `buy-item-${item.id}`,
        ...(ownedDecor || coins < item.cost ? { disabled: 'true' } : {}),
      },
    });
    buyBtn.addEventListener('click', () => callbacks.onBuyItem(item.id));
    body.appendChild(
      el('div', {
        className: 'card-row',
        children: [
          icon,
          el('div', {
            className: 'card-col',
            children: [
              el('strong', {
                text: item.kind === 'decor' ? item.name : `${item.name} (Stored: ${invCount})`,
              }),
              el('span', { className: 'muted-note', text: item.description }),
            ],
          }),
          buyBtn,
        ],
      })
    );
  }

  // Unlockable Island Habitats
  body.appendChild(el('strong', { text: 'Islands' }));
  for (const b of BIOMES) {
    const unlocked = progress.unlockedBiomes.includes(b.id);
    const btn = el('button', {
      className: unlocked ? 'px-btn' : 'px-btn px-btn-primary',
      text: unlocked ? 'Unlocked' : `Unlock (${b.unlockCost})`,
      attrs: {
        type: 'button',
        ...(unlocked || coins < b.unlockCost ? { disabled: 'true' } : {}),
      },
    });
    btn.addEventListener('click', () => callbacks.onUnlockBiome(b.id));
    body.appendChild(
      el('div', {
        className: 'card-row',
        children: [
          el('div', {
            className: 'card-col',
            children: [
              el('strong', { text: b.name }),
              el('span', { className: 'muted-note', text: b.description }),
            ],
          }),
          btn,
        ],
      })
    );
  }

  // Adoptable Companions
  const availableSpecies = SPECIES.filter((sp) => !progress.collection.includes(sp.id));
  if (availableSpecies.length > 0) {
    body.appendChild(el('strong', { text: 'Invite Companions' }));
    for (const sp of availableSpecies) {
      const biomeUnlocked = progress.unlockedBiomes.includes(sp.homeBiome);
      const canAfford = coins >= sp.unlockCost && biomeUnlocked;
      const portrait = atlases.createPetIconCanvas(sp.id, 2);
      const inviteBtn = el('button', {
        className: 'px-btn px-btn-primary',
        text: biomeUnlocked
          ? `Invite (${sp.unlockCost})`
          : `Needs ${getBiomeDef(sp.homeBiome).name}`,
        attrs: { type: 'button', ...(!canAfford ? { disabled: 'true' } : {}) },
      });
      inviteBtn.addEventListener('click', () => callbacks.onAdoptSpecies(sp.id));
      body.appendChild(
        el('div', {
          className: 'card-row',
          children: [
            portrait,
            el('div', {
              className: 'card-col',
              children: [
                el('strong', { text: sp.name }),
                el('span', {
                  className: 'muted-note',
                  text: `Home: ${getBiomeDef(sp.homeBiome).name}`,
                }),
              ],
            }),
            inviteBtn,
          ],
        })
      );
    }
  }

  const coinPill = el('span', {
    className: 'token-pill',
    children: [atlases.createIconCanvas('icon_coin', 1), el('span', { text: String(coins) })],
  });

  const header = el('div', {
    className: 'drawer-header',
    children: [
      el('div', {
        className: 'hud-group',
        children: [
          atlases.createIconCanvas('icon_shop', 2),
          el('h2', { className: 'drawer-title', text: 'Shop' }),
          coinPill,
        ],
      }),
      closeBtn,
    ],
  });
  const sheet = el('div', { className: 'drawer-sheet', children: [header, body] });
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) callbacks.onClose();
  });

  return backdrop;
}
