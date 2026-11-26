import type { GameAtlases } from '../core/atlas.ts';
import type { GameProgress } from '../core/schema.ts';
import { getBiomeDef, getSpeciesDef, SHOP_ITEMS } from '../data/catalog.ts';
import type { BiomeId } from '../systems/petNeeds.ts';
import { el } from './domSafe.ts';

export interface CareDrawerCallbacks {
  onClose: () => void;
  onFeedPet: (petId: string, itemId: string) => void;
  onPlayPet: (petId: string, itemId: string) => void;
  onGentlePet: (petId: string) => void;
  onMovePetBiome: (petId: string, biome: BiomeId) => void;
}

export function renderCareDrawer(
  atlases: GameAtlases,
  progress: GameProgress,
  callbacks: CareDrawerCallbacks
): HTMLElement {
  const defaultPet =
    progress.pets.find((p) => p.currentBiome === progress.activeBiome) ?? progress.pets[0]!;
  let selectedPetId = defaultPet.id;

  const backdrop = el('div', {
    className: 'drawer-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Storage chest' },
  });

  const closeBtn = el('button', {
    className: 'px-btn px-btn-compact',
    text: 'Close',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', callbacks.onClose);

  const body = el('div', { className: 'drawer-body' });

  const renderBody = (): void => {
    body.replaceChildren();
    const activePet = progress.pets.find((p) => p.id === selectedPetId) ?? progress.pets[0]!;
    const sp = getSpeciesDef(activePet.species);

    // Pet selector chips when player owns multiple pets
    if (progress.pets.length > 1) {
      const selectorRow = el('div', { className: 'chip-row' });
      for (const pet of progress.pets) {
        const btn = el('button', {
          className: pet.id === activePet.id ? 'px-btn px-btn-blue' : 'px-btn',
          text: pet.name,
          attrs: { type: 'button' },
        });
        btn.addEventListener('click', () => {
          selectedPetId = pet.id;
          renderBody();
        });
        selectorRow.appendChild(btn);
      }
      body.appendChild(selectorRow);
    }

    // Active pet quick status card
    const petBtn = el('button', {
      className: 'px-btn px-btn-accent',
      text: 'Pet',
      attrs: { type: 'button' },
    });
    petBtn.addEventListener('click', () => callbacks.onGentlePet(activePet.id));

    const makeMeter = (label: string, val: number, cls: string): HTMLElement =>
      el('div', {
        className: 'card-col',
        children: [
          el('span', { className: 'muted-note', text: `${label}: ${val}%` }),
          el('div', {
            className: 'meter',
            children: [
              el('div', { className: `meter-fill ${cls}`, attrs: { style: `width: ${val}%` } }),
            ],
          }),
        ],
      });

    body.appendChild(
      el('div', {
        className: 'card-row',
        children: [
          atlases.createPetIconCanvas(activePet.species, 2),
          el('div', {
            className: 'card-col',
            children: [
              el('strong', { text: `${activePet.name} (${sp?.name ?? activePet.species})` }),
              makeMeter('Hunger', activePet.hunger, 'meter-fill-green'),
              makeMeter('Mood', activePet.mood, 'meter-fill-amber'),
            ],
          }),
          petBtn,
        ],
      })
    );

    // Tappable Food & Toy Storage Grid — tap any collected food to feed your pet directly!
    body.appendChild(
      el('strong', { text: `Collected Food & Toys (Tap to give ${activePet.name})` })
    );

    const collectedItems = SHOP_ITEMS.filter(
      (item) => item.kind !== 'decor' && (progress.inventory[item.id] ?? 0) > 0
    );

    if (collectedItems.length === 0) {
      body.appendChild(
        el('div', {
          className: 'banner-soft',
          children: [
            el('span', {
              className: 'muted-note',
              text: 'Your storage chest is empty. Visit the Shop to buy food and toys!',
            }),
          ],
        })
      );
    } else {
      const grid = el('div', { className: 'storage-grid', attrs: { 'data-testid': 'storage-grid' } });
      for (const item of collectedItems) {
        const count = progress.inventory[item.id] ?? 0;
        const isFav =
          (item.kind === 'food' && sp?.favoriteFood === item.id) ||
          (item.kind === 'toy' && sp?.favoriteToy === item.id);

        const itemCard = el('button', {
          className: 'px-btn storage-item-btn',
          attrs: {
            type: 'button',
            'data-testid': `storage-item-${item.id}`,
            'aria-label': `Use ${item.name} (${count} stored)`,
          },
          children: [
            atlases.createIconCanvas(item.icon, 2),
            el('strong', { text: `${item.name} ×${count}` }),
            el('span', {
              className: 'muted-note',
              text:
                item.kind === 'food'
                  ? `+${item.hungerRestore} Hunger${isFav ? ' ★' : ''}`
                  : `+${item.moodRestore} Mood${isFav ? ' ★' : ''}`,
            }),
          ],
        });
        itemCard.addEventListener('click', () => {
          if (item.kind === 'food') {
            callbacks.onFeedPet(activePet.id, item.id);
          } else {
            callbacks.onPlayPet(activePet.id, item.id);
          }
        });
        grid.appendChild(itemCard);
      }
      body.appendChild(grid);
    }

    // Move pet between unlocked islands if > 1 unlocked
    if (progress.unlockedBiomes.length > 1) {
      const moveRow = el('div', { className: 'chip-row' });
      for (const bId of progress.unlockedBiomes) {
        const btn = el('button', {
          className: activePet.currentBiome === bId ? 'px-btn px-btn-blue' : 'px-btn',
          text: getBiomeDef(bId).name,
          attrs: { type: 'button' },
        });
        btn.addEventListener('click', () => callbacks.onMovePetBiome(activePet.id, bId));
        moveRow.appendChild(btn);
      }
      body.append(el('strong', { text: 'Move Companion To Island' }), moveRow);
    }
  };

  renderBody();

  const header = el('div', {
    className: 'drawer-header',
    children: [
      el('div', {
        className: 'hud-group',
        children: [
          atlases.createIconCanvas('icon_chest', 2),
          el('h2', { className: 'drawer-title', text: 'Storage' }),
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
