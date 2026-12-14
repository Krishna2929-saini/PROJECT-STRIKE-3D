
import './style.css';
import { Game } from './game.js';

window.addEventListener('DOMContentLoaded', async () => {
  const poki = window.PokiSDK;

  if (poki) {
    try {
      await poki.init();
    } catch (error) {
      console.warn('Poki SDK initialization failed:', error);
    }
  }

  new Game();

  if (poki) {
    poki.gameLoadingFinished();
  }
});
