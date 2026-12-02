// Thred side panel: slides in from the right edge of the page (like Simplify)
// instead of opening as a toolbar popup.
//
//   open      -> the Thred panel (an iframe of index.html) sits on the right side
//   collapsed -> the panel slides off-screen and a small tab with the cart score
//                stays on the edge; clicking the tab slides it back
//
// The arrow in the panel header collapses it, and the Thred toolbar icon toggles it.
// The page can't style anything inside a shadow root, so Amazon's CSS can't break ours.
//
// Note: this file is bundled into content.js, which can't import shared code at
// runtime. Only use `import type` here.

import type { CartState, Verdict } from './types';

const ROOT_ID = 'thred-side-panel';
const PANEL_WIDTH = 380;
const OPEN_KEY = 'thredPanelOpen';
const STATE_KEY = 'thredCart'; // same as STATE_KEY in types.ts

const SCORE_COLORS: Record<Verdict, string> = {
  good_choice: '#2E7D32',
  okay: '#D99A1A',
  consider_alternatives: '#D32F2F',
};

const LEAF_SVG = `
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#D23A3A" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    <path d="M20 3C10 3 5 9 5 15c0 2 .5 3.5 1.5 4.5"/><path d="M20 3c0 9-5 15-12 15"/><path d="M3 21l7-8"/>
  </svg>`;

const STYLES = `
  .panel {
    position: fixed; top: 0; right: 0; height: 100vh; width: ${PANEL_WIDTH}px;
    background: #fff; box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
    border-left: 1px solid #e5e7eb; z-index: 2147483647;
    transition: transform 0.3s ease;
  }
  .panel.collapsed { transform: translateX(100%); box-shadow: none; }
  .panel iframe { width: 100%; height: 100%; border: 0; display: block; }
  .tab {
    position: fixed; right: 0; top: 40%; z-index: 2147483647;
    display: flex; flex-direction: column; align-items: center; gap: 4px;
    padding: 10px 8px; border: 1px solid #e5e7eb; border-right: 0;
    border-radius: 10px 0 0 10px; background: #fff; cursor: pointer;
    box-shadow: -4px 2px 12px rgba(0, 0, 0, 0.12);
    font: 600 13px Arial, sans-serif; color: #111827;
    transition: transform 0.3s ease, opacity 0.3s ease;
  }
  .tab:hover { padding-right: 12px; }
  .tab.hidden { transform: translateX(100%); opacity: 0; pointer-events: none; }
  .tab .arrow { color: #6b7280; font-size: 14px; line-height: 1; }
`;

interface Panel {
  setOpen(open: boolean): void;
  toggle(): void;
}

let panel: Panel | null = null;

// Show the panel (creating it the first time). Opens unless the user collapsed it last time.
export async function showSidePanel(): Promise<Panel> {
  if (panel) return panel;
  const saved = await chrome.storage.local.get(OPEN_KEY);
  panel = createPanel(saved[OPEN_KEY] !== false);
  return panel;
}

// Toolbar icon: create and open the panel, or toggle it if it's already there.
export async function toggleSidePanel() {
  if (panel) panel.toggle();
  else (await showSidePanel()).setOpen(true);
}

function createPanel(startOpen: boolean): Panel {
  document.getElementById(ROOT_ID)?.remove();
  const host = document.createElement('div');
  host.id = ROOT_ID;
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = STYLES;

  const frameBox = document.createElement('div');
  frameBox.className = 'panel';
  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('index.html');
  iframe.title = 'Thred sustainability panel';
  frameBox.append(iframe);

  const tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'tab';
  tab.setAttribute('aria-label', 'Open Thred panel');
  tab.innerHTML = `<span class="arrow">‹</span>${LEAF_SVG}<span class="score"></span>`;

  shadow.append(style, frameBox, tab);
  document.documentElement.append(host);

  let open = startOpen;
  const render = () => {
    frameBox.classList.toggle('collapsed', !open);
    tab.classList.toggle('hidden', open);
    // Keep the hidden panel out of keyboard focus.
    iframe.tabIndex = open ? 0 : -1;
    frameBox.setAttribute('aria-hidden', String(!open));
  };
  const setOpen = (next: boolean) => {
    open = next;
    render();
    chrome.storage.local.set({ [OPEN_KEY]: open });
  };

  tab.addEventListener('click', () => setOpen(true));

  // The arrow inside the panel asks the page to collapse it. Only trust
  // messages that really come from our own iframe.
  window.addEventListener('message', event => {
    if (event.source === iframe.contentWindow && event.data?.type === 'THRED_COLLAPSE') {
      setOpen(false);
    }
  });

  // Show the cart score on the collapsed tab, and keep it updated.
  const scoreEl = tab.querySelector<HTMLSpanElement>('.score')!;
  const showScore = (state: CartState | undefined) => {
    if (state?.status === 'ready') {
      scoreEl.textContent = String(state.response.cart.average_total);
      scoreEl.style.color = SCORE_COLORS[state.response.cart.verdict];
    } else {
      scoreEl.textContent = state?.status === 'loading' ? '…' : '';
    }
  };
  chrome.storage.local.get(STATE_KEY).then(saved => showScore(saved[STATE_KEY] as CartState | undefined));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATE_KEY]) showScore(changes[STATE_KEY].newValue as CartState | undefined);
  });

  render();
  return { setOpen, toggle: () => setOpen(!open) };
}
