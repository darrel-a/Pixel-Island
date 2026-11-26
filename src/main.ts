import '@fontsource/press-start-2p/400.css';
import './styles/firered.css';
import { GameAtlases } from './core/atlas.ts';
import { IslandPetsApp } from './app.ts';
import { el } from './ui/domSafe.ts';

async function bootstrap(): Promise<void> {
  const mount = document.getElementById('app');
  if (!mount) {
    return;
  }

  try {
    const atlases = await GameAtlases.load();
    new IslandPetsApp(mount, atlases);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load island assets.';
    mount.appendChild(
      el('div', {
        className: 'firered-panel dialogue-box',
        text: `Oops, Island Pets could not start: ${msg}`,
      })
    );
  }
}

void bootstrap();
