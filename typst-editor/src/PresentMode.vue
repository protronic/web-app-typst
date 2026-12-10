<template>
  <!-- On the body: an overlay inside the editor could be clipped or
       positioned by an ancestor of the host page. -->
  <Teleport to="body">
    <div
      ref="rootElement"
      class="typst-present"
      :class="{idle: !controlsVisible}"
      role="dialog"
      aria-label="Präsentation"
      tabindex="-1"
      :data-slide="index + 1"
      :data-black="black"
      :data-fullscreen="fullscreen"
      :data-video="videoState"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointercancel="pointerStart = null"
      @pointermove="onPointerMove"
    >
      <div ref="stageElement" class="present-stage" />
      <div v-if="black" class="present-black" />
      <div v-if="typed" class="present-goto" role="status">Gehe zu Folie {{ typed }}</div>
      <div
        class="present-bar"
        :class="{shown: controlsVisible}"
        role="group"
        aria-label="Steuerung der Vorführung"
        @pointerdown.stop
        @pointerup.stop
      >
        <button type="button" title="Vorherige Folie" aria-label="Vorherige Folie" @click="previous">
          <ToolbarIcon name="caretLeft" />
        </button>
        <span class="present-counter">{{ index + 1 }} / {{ count }}</span>
        <button type="button" title="Nächste Folie" aria-label="Nächste Folie" @click="next">
          <ToolbarIcon name="caretRight" />
        </button>
        <button
          v-if="videoState"
          type="button"
          class="present-video-toggle"
          :title="videoState === 'playing' ? 'Video anhalten (K)' : 'Video abspielen (K)'"
          :aria-label="videoState === 'playing' ? 'Video anhalten' : 'Video abspielen'"
          :aria-pressed="videoState === 'playing'"
          @click="toggleVideo"
        >
          <ToolbarIcon name="video" />
        </button>
        <button
          type="button"
          title="Bildschirm schwarz schalten (B)"
          aria-label="Bildschirm schwarz schalten"
          :aria-pressed="black"
          @click="black = !black"
        >
          <ToolbarIcon name="blank" />
        </button>
        <button type="button" title="Vorführung beenden (Esc)" aria-label="Vorführung beenden" @click="close">
          <ToolbarIcon name="close" />
        </button>
      </div>
    </div>
  </Teleport>
</template>

<script lang="ts">
/**
 * A video on a slide (#video of the presentation template): file as written
 * in the document, 0-based page, position and size in pt of the page.
 */
export type PresentVideo = {
  file: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  autoplay: boolean;
  loop: boolean;
  muted: boolean;
};
</script>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref, watch} from 'vue';
import ToolbarIcon from './ToolbarIcon.vue';

/**
 * Shows the compiled document one page per screen. `svg` is the SVG of the
 * preview (all pages as `g.typst-page`, see separatePages in App.vue); it is
 * copied once, so nothing is compiled or rendered again per slide.
 */
const props = withDefaults(
  defineProps<{
    svg: SVGSVGElement;
    start?: number;
    /** Videos lie over their poster image on the slide and play there. */
    videos?: PresentVideo[];
    loadVideo?: (file: string) => Promise<Blob>;
  }>(),
  {start: 0, videos: () => [], loadVideo: undefined},
);

const emit = defineEmits<{(event: 'close'): void}>();

const CONTROLS_MS = 2500;
// A horizontal movement of this many pixels is a swipe, less than TAP a tap or click.
const SWIPE = 40;
const TAP = 10;

const rootElement = ref<HTMLDivElement>();
const stageElement = ref<HTMLDivElement>();
const index = ref(0);
const count = ref(0);
const black = ref(false);
const fullscreen = ref(false);
const controlsVisible = ref(false);
// Digits typed so far; Enter jumps to that slide.
const typed = ref('');

let pages: SVGGElement[] = [];
let sheets: SVGElement[] = [];
let copy: SVGSVGElement | undefined;
let controlsTimer = 0;
let pointerStart: {id: number; x: number; y: number} | null = null;
let shownIndex = -1;

type Player = {element: HTMLVideoElement; page: number; autoplay: boolean; url?: string};
let players: Player[] = [];
// Videos the black screen stopped; they go on when it ends.
let stoppedByBlack: Player[] = [];
// State of the video on the current slide, '' without one.
const videoState = ref<'' | 'playing' | 'paused'>('');
let lastMove: {x: number; y: number} | null = null;
let closed = false;

function show(target: number): void {
  if (!copy || !pages.length) return;
  index.value = Math.min(Math.max(target, 0), pages.length - 1);
  pages.forEach((page, i) => {
    const visible = i === index.value;
    page.style.display = visible ? '' : 'none';
    if (sheets[i]) sheets[i].style.display = visible ? '' : 'none';
  });
  const page = pages[index.value];
  const [, left = '0', top = '0'] =
    /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(page.getAttribute('transform') ?? '') ?? [];
  const width = page.getAttribute('data-page-width');
  const height = page.getAttribute('data-page-height');
  // The default preserveAspectRatio fits the page into the screen and centres it.
  if (Number(width) > 0 && Number(height) > 0) copy.setAttribute('viewBox', `${left} ${top} ${width} ${height}`);
  const changed = index.value !== shownIndex;
  shownIndex = index.value;
  syncVideos(changed);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';

/**
 * Puts a video element over the poster image of every video, inside the page
 * of the copy: it scales with the slide. The files load in the background;
 * until then the poster shows through.
 */
function setUpVideos(): void {
  for (const video of props.videos) {
    const page = pages[video.page];
    if (!page || !(video.width > 0) || !(video.height > 0)) continue;
    const holder = document.createElementNS(SVG_NS, 'foreignObject');
    holder.setAttribute('class', 'present-video');
    holder.setAttribute('x', String(video.x));
    holder.setAttribute('y', String(video.y));
    holder.setAttribute('width', String(video.width));
    holder.setAttribute('height', String(video.height));
    const element = document.createElementNS(XHTML_NS, 'video') as HTMLVideoElement;
    element.setAttribute('playsinline', '');
    element.preload = 'auto';
    element.loop = video.loop;
    element.muted = video.muted;
    element.dataset.file = video.file;
    element.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;background:transparent';
    element.addEventListener('play', updateVideoState);
    element.addEventListener('pause', updateVideoState);
    element.addEventListener('ended', updateVideoState);
    holder.appendChild(element);
    page.appendChild(holder);
    const player: Player = {element, page: video.page, autoplay: video.autoplay};
    players.push(player);
    if (!props.loadVideo) continue;
    props
      .loadVideo(video.file)
      .then((blob) => {
        if (closed) return;
        player.url = URL.createObjectURL(blob);
        element.src = player.url;
        if (player.page === index.value && player.autoplay && !black.value) play(player);
      })
      .catch((err: unknown) => {
        element.dataset.error = err instanceof Error ? err.message : String(err);
      });
  }
}

function play(player: Player): void {
  if (!player.url) return;
  player.element.play().catch((err: unknown) => {
    // Without a click the browser may refuse sound: play it muted instead.
    if ((err as Error)?.name !== 'NotAllowedError' || player.element.muted) return;
    player.element.muted = true;
    void player.element.play().catch((): void => undefined);
  });
}

function currentPlayers(): Player[] {
  return players.filter((player) => player.page === index.value);
}

function updateVideoState(): void {
  const current = currentPlayers();
  videoState.value = !current.length ? '' : current.some((player) => !player.element.paused) ? 'playing' : 'paused';
}

/** Stops the videos of other slides; on a new slide its own start from the beginning. */
function syncVideos(changed: boolean): void {
  for (const player of players) {
    if (player.page !== index.value) {
      if (!player.element.paused) player.element.pause();
    } else if (changed) {
      if (player.element.readyState > 0) player.element.currentTime = 0;
      if (player.autoplay && !black.value) play(player);
    }
  }
  updateVideoState();
}

/** K, the button in the bar or a click on the video. */
function toggleVideo(): void {
  const current = currentPlayers();
  if (!current.length) return;
  if (current.some((player) => !player.element.paused)) {
    for (const player of current) player.element.pause();
  } else {
    if (black.value) black.value = false;
    for (const player of current) {
      if (player.element.ended) player.element.currentTime = 0;
      play(player);
    }
  }
}

watch(black, (isBlack) => {
  if (isBlack) {
    stoppedByBlack = players.filter((player) => !player.element.paused);
    for (const player of stoppedByBlack) player.element.pause();
  } else {
    for (const player of stoppedByBlack) if (player.page === index.value) play(player);
    stoppedByBlack = [];
  }
});

/** A navigation while the screen is black only brings the slide back. */
function go(target: number): void {
  if (black.value) black.value = false;
  else show(target);
}

function next(): void {
  go(index.value + 1);
}

function previous(): void {
  go(index.value - 1);
}

function close(): void {
  if (closed) return;
  closed = true;
  if (document.fullscreenElement && document.fullscreenElement === rootElement.value) {
    void document.exitFullscreen().catch((): void => undefined);
  }
  emit('close');
}

function onKeydown(event: KeyboardEvent): void {
  // Nothing reaches the editor behind the presentation.
  event.stopPropagation();
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key;
  if (/^\d$/.test(key)) {
    typed.value = (typed.value + key).slice(-4);
    event.preventDefault();
    return;
  }
  const number = typed.value;
  typed.value = '';
  if (key === 'Enter') {
    if (number) {
      black.value = false;
      show(Number(number) - 1);
    }
  } else if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(key)) next();
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(key)) previous();
  else if (key === 'Home') go(0);
  else if (key === 'End') go(pages.length - 1);
  else if (key === 'b' || key === 'B' || key === '.') black.value = !black.value;
  else if (key === 'k' || key === 'K') toggleVideo();
  else if (key === 'Escape') close();
  // Tab would move the focus into the page behind the overlay.
  else if (key !== 'Tab') return;
  event.preventDefault();
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  pointerStart = {id: event.pointerId, x: event.clientX, y: event.clientY};
}

function onPointerUp(event: PointerEvent): void {
  const start = pointerStart;
  pointerStart = null;
  if (!start || start.id !== event.pointerId) return;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  const onVideo = event.composedPath().some((target) => target instanceof HTMLVideoElement);
  if (onVideo && Math.abs(dx) < TAP && Math.abs(dy) < TAP) {
    // A click on a video plays or stops it instead of turning the slide.
    toggleVideo();
    return;
  }
  if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (dx < 0) next();
    else previous();
  } else if (Math.abs(dx) < TAP && Math.abs(dy) < TAP) next();
}

function onPointerMove(event: PointerEvent): void {
  // Browsers also report a "move" when the page changes below a resting pointer.
  const moved = lastMove && (lastMove.x !== event.clientX || lastMove.y !== event.clientY);
  lastMove = {x: event.clientX, y: event.clientY};
  if (!moved) return;
  controlsVisible.value = true;
  window.clearTimeout(controlsTimer);
  controlsTimer = window.setTimeout(() => {
    controlsVisible.value = false;
  }, CONTROLS_MS);
}

function onFullscreenChange(): void {
  // Escape in real fullscreen is taken by the browser: leaving it ends the presentation.
  if (fullscreen.value && document.fullscreenElement !== rootElement.value) close();
}

onMounted(() => {
  const root = rootElement.value!;
  // The SVG of Typst carries global style rules; a shadow root contains
  // them, as in the preview.
  const shadow = stageElement.value!.attachShadow({mode: 'open'});
  shadow.innerHTML =
    '<style>' +
    ':host { display: block; width: 100%; height: 100%; }' +
    'svg { display: block; width: 100%; height: 100%; }' +
    '.page-sheet { fill: #ffffff; }' +
    '</style>';
  copy = props.svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('width');
  copy.removeAttribute('height');
  pages = [...copy.querySelectorAll<SVGGElement>(':scope > g.typst-page')];
  sheets = [...copy.querySelectorAll<SVGElement>(':scope > .page-sheet')];
  count.value = pages.length;
  shadow.appendChild(copy);
  setUpVideos();
  show(props.start);

  window.addEventListener('keydown', onKeydown, true);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  root.focus();
  // Without fullscreen (refused by the browser, no API as on phones) the
  // presentation stays an overlay over the whole window.
  void (async () => {
    try {
      await root.requestFullscreen();
      fullscreen.value = document.fullscreenElement === root;
      if (closed && fullscreen.value) void document.exitFullscreen().catch((): void => undefined);
    } catch {
      fullscreen.value = false;
    }
  })();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  window.clearTimeout(controlsTimer);
  if (rootElement.value && document.fullscreenElement === rootElement.value) {
    void document.exitFullscreen().catch((): void => undefined);
  }
  closed = true;
  for (const player of players) {
    player.element.pause();
    player.element.removeAttribute('src');
    player.element.load();
    if (player.url) URL.revokeObjectURL(player.url);
  }
  players = [];
});
</script>

<style scoped>
.typst-present {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  background: #000000;
  color: #ffffff;
  font-family: var(--oc-font-family, sans-serif);
  outline: none;
  user-select: none;
  /* Swipes go to the presentation instead of scrolling or zooming the page. */
  touch-action: none;
}

.typst-present.idle {
  cursor: none;
}

.present-stage,
.present-black {
  position: absolute;
  inset: 0;
}

.present-black {
  background: #000000;
}

.present-bar {
  position: absolute;
  bottom: 16px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 20px;
  background: rgba(32, 32, 32, 0.85);
  font-size: 14px;
  transform: translateX(-50%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s;
}

.present-bar.shown {
  opacity: 1;
  pointer-events: auto;
}

.present-bar button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.present-bar button:hover,
.present-bar button[aria-pressed='true'] {
  background: rgba(255, 255, 255, 0.2);
}

.present-counter {
  min-width: 56px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.present-goto {
  position: absolute;
  top: 16px;
  right: 16px;
  padding: 4px 10px;
  border-radius: 12px;
  background: rgba(32, 32, 32, 0.85);
  font-size: 14px;
}
</style>
