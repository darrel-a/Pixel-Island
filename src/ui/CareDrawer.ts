import type { GameAtlases } from '../core/atlas.ts';
import { photoFileToPixelDataUrl } from '../core/pixelPhoto.ts';
import type { GameProgress } from '../core/schema.ts';
import { getBiomeDef, getSpeciesDef, SHOP_ITEMS } from '../data/catalog.ts';
import { getEffectiveMood, type BiomeId } from '../systems/petNeeds.ts';
import { el } from './domSafe.ts';

export interface CareDrawerCallbacks {
  onClose: () => void;
  onFeedPet: (petId: string, itemId: string) => void;
  onPlayPet: (petId: string, itemId: string) => void;
  onGentlePet: (petId: string) => void;
  onMovePetBiome: (petId: string, biome: BiomeId) => void;
  onRenamePet: (petId: string, nextName: string) => void;
  onSetPetAvatar: (petId: string, dataUrl: string | undefined) => void;
}

export function renderCareDrawer(
  atlases: GameAtlases,
  progress: GameProgress,
  callbacks: CareDrawerCallbacks
): HTMLElement {
  const defaultPet =
    progress.pets.find((p) => p.currentBiome === progress.activeBiome) ?? progress.pets[0]!;
  let selectedPetId = defaultPet.id;
  let showCustomize = false;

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
    const effMood = getEffectiveMood(activePet);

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

    // Hibernation failsafe banner (never permadeath — always gently recoverable)
    if (activePet.state === 'hibernating') {
      body.appendChild(
        el('div', {
          className: 'banner-soft',
          attrs: { 'data-testid': 'hibernation-banner' },
          children: [
            el('span', {
              className: 'muted-note',
              text: `${activePet.name} is safely hibernating. Tap any snack below or complete 1 task to wake them right up!`,
            }),
          ],
        })
      );
    }

    // Companion portrait (custom 24x24 pixel photo badge or default species sprite)
    const portrait: HTMLElement = activePet.avatarDataUrl
      ? el('img', {
          className: 'pixel-icon',
          attrs: {
            src: activePet.avatarDataUrl,
            width: '48',
            height: '48',
            alt: `${activePet.name} custom pixel portrait`,
            'data-testid': 'custom-pet-avatar',
          },
        })
      : atlases.createPetIconCanvas(activePet.species, 2);

    const petBtn = el('button', {
      className: 'px-btn px-btn-accent',
      text: 'Pet',
      attrs: { type: 'button', 'data-testid': 'pet-interact-btn' },
    });
    petBtn.addEventListener('click', () => callbacks.onGentlePet(activePet.id));

    const editBtn = el('button', {
      className: 'px-btn px-btn-compact',
      text: showCustomize ? 'Hide' : 'Edit',
      attrs: { type: 'button', 'data-testid': 'toggle-customize-pet-btn' },
    });
    editBtn.addEventListener('click', () => {
      showCustomize = !showCustomize;
      renderBody();
    });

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
          portrait,
          el('div', {
            className: 'card-col',
            children: [
              el('strong', {
                text: `${activePet.name} (${sp?.name ?? activePet.species})`,
                attrs: { 'data-testid': 'active-pet-heading' },
              }),
              el('span', {
                className: 'muted-note',
                text: `State: ${activePet.state} · Care: ${activePet.careCount}`,
              }),
              makeMeter('Hunger', activePet.hunger, 'meter-fill-green'),
              makeMeter('Mood', effMood, 'meter-fill-amber'),
            ],
          }),
          el('div', { className: 'chip-row', children: [petBtn, editBtn] }),
        ],
      })
    );

    // Optional inline Critter Renaming + Client-Side 24x24 Photo-to-Pixel Badge
    if (showCustomize) {
      const nameInput = el('input', {
        className: 'px-input',
        attrs: {
          type: 'text',
          maxlength: '24',
          value: activePet.name,
          placeholder: 'Companion name...',
          'aria-label': 'Rename companion',
          'data-testid': 'rename-pet-input',
        },
      });
      const saveNameBtn = el('button', {
        className: 'px-btn px-btn-primary',
        text: 'Save',
        attrs: { type: 'button', 'data-testid': 'save-pet-name-btn' },
      });
      saveNameBtn.addEventListener('click', () => {
        const clean = nameInput.value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
        if (clean) {
          callbacks.onRenamePet(activePet.id, clean);
        }
      });

      const photoStatus = el('span', {
        className: 'muted-note',
        attrs: { role: 'status', 'data-testid': 'photo-pixel-status' },
        text: 'Optional: pick a photo (PNG/JPG/WebP, max 5 MB) to downscale into a 24×24 pixel badge locally.',
      });
      const fileInput = el('input', {
        attrs: {
          type: 'file',
          accept: 'image/png,image/jpeg,image/webp',
          'aria-label': 'Upload photo for 24x24 pixel portrait',
          'data-testid': 'pet-photo-input',
          style: 'display: none',
        },
      });
      const pickPhotoBtn = el('button', {
        className: 'px-btn px-btn-blue px-btn-compact',
        text: 'Pixel Photo',
        attrs: { type: 'button', 'data-testid': 'pick-pet-photo-btn' },
      });
      pickPhotoBtn.addEventListener('click', () => fileInput.click());

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0] ?? null;
        const res = await photoFileToPixelDataUrl(file);
        photoStatus.textContent = res.message;
        if (res.ok && res.dataUrl) {
          callbacks.onSetPetAvatar(activePet.id, res.dataUrl);
        }
        fileInput.value = '';
      });

      const photoActions: HTMLElement[] = [pickPhotoBtn, fileInput];
      if (activePet.avatarDataUrl) {
        const clearPhotoBtn = el('button', {
          className: 'px-btn px-btn-compact',
          text: 'Reset Sprite',
          attrs: { type: 'button', 'data-testid': 'reset-pet-photo-btn' },
        });
        clearPhotoBtn.addEventListener('click', () => callbacks.onSetPetAvatar(activePet.id, undefined));
        photoActions.push(clearPhotoBtn);
      }

      body.appendChild(
        el('div', {
          className: 'card-row',
          attrs: { 'data-testid': 'pet-customize-panel' },
          children: [
            el('div', {
              className: 'card-col',
              children: [
                el('strong', { text: 'Inspect & Customize Companion' }),
                el('div', { className: 'chip-row', children: [nameInput, saveNameBtn] }),
                photoStatus,
                el('div', { className: 'chip-row', children: photoActions }),
              ],
            }),
          ],
        })
      );
    }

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
              text: 'Your storage chest is empty. Complete 3 tasks for a Reward Chest or visit the Shop!',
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
