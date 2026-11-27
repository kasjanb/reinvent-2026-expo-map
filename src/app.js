/* ==========================================================================
   re:Invent 2026 expo floor map

   Sections
     1. Data and settings
     2. Saved marks and notes
     3. Small helpers
     4. Drawing the booths
     5. Pan and zoom
     6. Selecting a booth and the details card
     7. Search, filters and the list
     8. Colour by field
     9. Export, restore and reset
    10. Menu
    11. Start-up
   ========================================================================== */
(function () {
  "use strict";

  /* ------------------------------------------------------------------------
     1. Data and settings
     ------------------------------------------------------------------------ */

  // build.py puts the floor-plan data on the page as window.EXPO_DATA.
  const { width: MAP_WIDTH, height: MAP_HEIGHT, booths: BOOTHS, landmarks: LANDMARKS } = window.EXPO_DATA;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const WIDE_SCREEN = 860;       // px; matches the breakpoint in styles.css
  const MAX_ZOOM = 7;
  const MIN_LABEL_SIZE = 5.2;    // px on screen; smaller labels are hidden
  const DOUBLE_TAP_MS = 400;
  const DRAG_THRESHOLD = 6;      // px a finger may move and still count as a tap
  const EXPORT_FILE_NAME = "reinvent-2026-notes.json";

  // Each field's colour as [hue, saturation %]. Lightness is set in styles.css.
  const FIELD_COLOURS = {
    "Security": [355, 58],
    "Identity": [322, 48],
    "Observability": [265, 42],
    "Data": [205, 62],
    "Databases": [182, 60],
    "AI": [288, 45],
    "DevTools": [230, 50],
    "Cloud cost": [145, 50],
    "Cloud ops": [165, 55],
    "Consulting": [28, 60],
    "Networking": [196, 45],
    "Backup": [48, 62],
    "Business apps": [12, 55],
    "Hardware": [215, 18],
    "AWS": [30, 85],
    "Finance": [100, 42],
    "Training": [72, 50],
    "Media": [300, 30],
  };
  const UNTAGGED = "Untagged";

  // Booth numbers are unique, so they double as ids.
  const boothById = new Map(BOOTHS.map((booth) => [booth.number, booth]));

  const $ = (id) => document.getElementById(id);
  const app = $("app");
  const mapElement = $("map");
  const stage = $("stage");
  const svg = $("booths");

  /* ------------------------------------------------------------------------
     2. Saved marks and notes
     ------------------------------------------------------------------------ */

  const STORAGE_KEY = "reinvent26-expo-v2";
  const SETTINGS_KEY = "reinvent26-ui";

  // toVisit, visited and followUp map a booth id to the time it was marked.
  // names holds booths the user renamed; notes holds their notes.
  function emptyState() {
    return { savedAt: 0, toVisit: {}, visited: {}, followUp: {}, names: {}, notes: {} };
  }

  // Turns anything read from storage or a file into a valid state object.
  // Also accepts the short keys (v, w, f, ts) used by earlier versions.
  function cleanState(raw) {
    const state = emptyState();
    if (!raw || typeof raw !== "object") return state;

    state.savedAt = Number(raw.savedAt || raw.ts) || 0;

    const sources = {
      toVisit: raw.toVisit || raw.w,
      visited: raw.visited || raw.v,
      followUp: raw.followUp || raw.f,
      names: raw.names,
      notes: raw.notes,
    };
    for (const [key, source] of Object.entries(sources)) {
      if (!source || typeof source !== "object") continue;
      for (const [id, value] of Object.entries(source)) {
        if (!boothById.has(id) || !value) continue;
        const isText = key === "names" || key === "notes";
        state[key][id] = isText ? String(value).slice(0, 1000) : (typeof value === "number" && value > 1 ? value : 1);
      }
    }
    return state;
  }

  function readStorage(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (error) {
      return null; // storage blocked or the saved text is damaged
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Storage can be full or blocked; the map still works for this visit.
    }
  }

  let state = cleanState(readStorage(STORAGE_KEY));

  function saveState() {
    state.savedAt = Date.now();
    writeStorage(STORAGE_KEY, state);
  }

  // View settings that are remembered but are not part of an export.
  const settings = { colourByField: false, hiddenFields: {} };
  {
    const saved = readStorage(SETTINGS_KEY);
    if (saved && typeof saved === "object") {
      settings.colourByField = Boolean(saved.colourByField);
      if (saved.hiddenFields && typeof saved.hiddenFields === "object") settings.hiddenFields = saved.hiddenFields;
    }
  }
  const saveSettings = () => writeStorage(SETTINGS_KEY, settings);

  /* ------------------------------------------------------------------------
     3. Small helpers
     ------------------------------------------------------------------------ */

  const isVisited = (booth) => Boolean(state.visited[booth.number]);
  const needsFollowUp = (booth) => Boolean(state.followUp[booth.number]);
  // A booth stops being "to visit" once it has been visited.
  const isToVisit = (booth) => Boolean(state.toVisit[booth.number]) && !isVisited(booth);
  const isHold = (booth) => booth.type === "hold";

  // The name to show: the user's own name for the booth if they set one.
  const nameOf = (booth) => state.names[booth.number] || booth.name || "";
  const fieldOf = (booth) => booth.field || UNTAGGED;

  // "✓", "★", "⚑" or a combination, for the map and the list.
  function statusSymbol(booth) {
    const main = isVisited(booth) ? "✓" : isToVisit(booth) ? "★" : "";
    return main + (needsFollowUp(booth) ? "⚑" : "");
  }

  // "Datadog" -> "DA", "Capital One" -> "CO"
  function initials(name) {
    const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0];
    return letters.toUpperCase();
  }

  // Gives an element its field colour through CSS variables.
  function paintField(element, field) {
    const colour = FIELD_COLOURS[field];
    if (colour) {
      element.style.setProperty("--hue", colour[0]);
      element.style.setProperty("--saturation", colour[1] + "%");
    } else {
      element.style.removeProperty("--hue");
      element.style.removeProperty("--saturation");
    }
  }

  function createSvg(tag, attributes) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes || {})) element.setAttribute(name, value);
    return element;
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const isWideScreen = () => window.innerWidth >= WIDE_SCREEN;
  const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------------
     4. Drawing the booths
     ------------------------------------------------------------------------ */

  const boothParts = new Map();  // booth id -> { group, nameText, markText }
  const scalableLabels = [];     // every <text>, so small ones can be hidden

  // Every way to split a list of words into exactly `count` lines.
  function lineBreaks(words, count) {
    if (count === 1) return [[words.join(" ")]];
    const results = [];
    for (let i = 1; i <= words.length - count + 1; i++) {
      const firstLine = words.slice(0, i).join(" ");
      for (const rest of lineBreaks(words.slice(i), count - 1)) results.push([firstLine, ...rest]);
    }
    return results;
  }

  // Picks the line breaks and font size that make a name as large as possible
  // inside a box. Letters are assumed to be about half as wide as they are tall.
  function fitLabel(name, boxWidth, boxHeight) {
    const words = name.split(/\s+/).filter(Boolean).slice(0, 7);
    let best = null;
    for (let count = 1; count <= Math.min(3, words.length); count++) {
      for (const lines of lineBreaks(words, count)) {
        const longest = Math.max(2, ...lines.map((line) => line.length));
        const size = Math.min((boxWidth * 0.86) / (longest * 0.52), (boxHeight * 0.72) / (lines.length * 1.08));
        if (!best || size > best.size) best = { size, lines };
      }
    }
    // Keep big booths from shouting: cap the size relative to the booth.
    if (best) best.size = Math.min(best.size, 58, Math.min(boxWidth, boxHeight) * 0.24);
    return best;
  }

  function drawLandmarks() {
    for (const landmark of LANDMARKS) {
      const text = createSvg("text", {
        class: "landmark",
        x: landmark.x,
        y: landmark.y,
        "font-size": landmark.size,
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      if (landmark.rotate) text.setAttribute("transform", `rotate(${landmark.rotate} ${landmark.x} ${landmark.y})`);
      text.textContent = landmark.text;
      text.labelSize = landmark.size * 1.3;
      svg.appendChild(text);
      scalableLabels.push(text);
    }
  }

  function drawBooth(booth) {
    const group = createSvg("g", { class: `booth type-${booth.type}`, "data-id": booth.number });
    group.appendChild(createSvg("polygon", { class: "shape", points: booth.points.join(" ") }));

    // Booth number in the top-left corner, on booths wide enough to hold it.
    if (booth.width >= 40) {
      const size = clamp(booth.width * 0.11, 6, 15);
      const numberText = createSvg("text", { class: "number", x: booth.x + size * 0.3, y: booth.y + size, "font-size": size.toFixed(1) });
      numberText.textContent = booth.number;
      numberText.labelSize = size;
      group.appendChild(numberText);
      scalableLabels.push(numberText);
    }

    const nameText = createSvg("text", { class: "name" });
    group.appendChild(nameText);
    scalableLabels.push(nameText);

    // Status symbol in the top-right corner; filled in by renderMap().
    const markSize = clamp(Math.min(booth.width, booth.height) * 0.36, 7, 26);
    const markText = createSvg("text", {
      class: "mark",
      x: booth.x + booth.width - markSize * 0.2,
      y: booth.y + markSize * 0.95,
      "font-size": markSize.toFixed(1),
    });
    group.appendChild(markText);

    if (booth.field) {
      paintField(group, booth.field);
      group.classList.add("has-field");
    }

    boothParts.set(booth.number, { group, nameText, markText });
    svg.appendChild(group);
    drawBoothName(booth);
  }

  // Writes the booth's name into its shape. Called again after a rename.
  function drawBoothName(booth) {
    const { nameText } = boothParts.get(booth.number);
    nameText.replaceChildren();
    nameText.labelSize = 0;

    const name = isHold(booth) ? "Hold" : nameOf(booth);
    if (!name) return;

    // Booths that are not rectangles (GeekWire's corner) get a smaller label
    // box placed over their widest part.
    const box = booth.irregular
      ? { width: booth.width * 0.5, height: booth.height * 0.45, centreX: booth.x + booth.width * 0.3, centreY: booth.y + booth.height * 0.32 }
      : { width: booth.width, height: booth.height, centreX: booth.x + booth.width / 2, centreY: booth.y + booth.height / 2 };

    const label = fitLabel(name, box.width, box.height);
    if (!label) return;

    const lineHeight = label.size * 1.08;
    const firstBaseline = box.centreY - ((label.lines.length - 1) * lineHeight) / 2 + label.size * 0.34;
    nameText.setAttribute("font-size", label.size.toFixed(2));
    nameText.labelSize = label.size;
    label.lines.forEach((line, index) => {
      const tspan = createSvg("tspan", { x: box.centreX.toFixed(1), y: (firstBaseline + index * lineHeight).toFixed(1) });
      tspan.textContent = line;
      nameText.appendChild(tspan);
    });
    updateLabelVisibility(true);
  }

  /* ------------------------------------------------------------------------
     5. Pan and zoom
     ------------------------------------------------------------------------ */

  // scale is screen pixels per map unit; x and y are the map's top-left
  // corner inside the map element.
  const view = { scale: 1, x: 0, y: 0 };
  let minZoom = 0.1;
  let labelScale = -1; // the scale labels were last shown or hidden for

  const mapSize = () => ({ width: mapElement.clientWidth, height: mapElement.clientHeight });
  const fitScale = () => Math.min(mapElement.clientWidth / MAP_WIDTH, mapElement.clientHeight / MAP_HEIGHT);

  // Moves and resizes the stage to match `view`. Resizing the stage, instead
  // of using a CSS scale, keeps the SVG text sharp at every zoom level.
  function applyView() {
    const size = mapSize();
    const margin = 60; // how much of the map must stay on screen
    view.scale = clamp(view.scale, minZoom, MAX_ZOOM);
    view.x = clamp(view.x, margin - MAP_WIDTH * view.scale, size.width - margin);
    view.y = clamp(view.y, margin - MAP_HEIGHT * view.scale, size.height - margin);

    stage.style.width = `${MAP_WIDTH * view.scale}px`;
    stage.style.height = `${MAP_HEIGHT * view.scale}px`;
    stage.style.transform = `translate3d(${view.x}px, ${view.y}px, 0)`;
    updateLabelVisibility(false);
  }

  // Hides labels that would be too small to read at the current zoom.
  function updateLabelVisibility(force) {
    if (!force && Math.abs(view.scale - labelScale) / view.scale < 0.04) return;
    labelScale = view.scale;
    for (const label of scalableLabels) {
      label.style.display = label.labelSize * view.scale >= MIN_LABEL_SIZE ? "" : "none";
    }
  }

  function showWholeFloor() {
    const size = mapSize();
    minZoom = fitScale() * 0.7;
    view.scale = fitScale() * 0.98;
    view.x = (size.width - MAP_WIDTH * view.scale) / 2;
    view.y = (size.height - MAP_HEIGHT * view.scale) / 2;
    applyView();
  }

  // Zooms by `factor`, keeping the point under (screenX, screenY) still.
  function zoomAt(screenX, screenY, factor) {
    const newScale = clamp(view.scale * factor, minZoom, MAX_ZOOM);
    const change = newScale / view.scale;
    view.x = screenX - (screenX - view.x) * change;
    view.y = screenY - (screenY - view.y) * change;
    view.scale = newScale;
    applyView();
  }

  let animationFrame = null;

  function animateTo(target) {
    cancelAnimationFrame(animationFrame);
    if (prefersReducedMotion()) {
      Object.assign(view, target);
      applyView();
      return;
    }
    const from = { ...view };
    const startTime = performance.now();
    const duration = 380;
    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      view.scale = from.scale + (target.scale - from.scale) * eased;
      view.x = from.x + (target.x - from.x) * eased;
      view.y = from.y + (target.y - from.y) * eased;
      applyView();
      if (progress < 1) animationFrame = requestAnimationFrame(step);
    };
    animationFrame = requestAnimationFrame(step);
  }

  // Centres a booth in the part of the map the details card does not cover.
  function moveToBooth(booth) {
    const size = mapSize();
    const card = $("card");
    const cardHeight = card.hidden || isWideScreen() ? 0 : card.offsetHeight + 16;
    const freeHeight = Math.max(120, size.height - cardHeight);
    const longestSide = Math.max(booth.width, booth.height);

    let scale = Math.max(view.scale, Math.min(120 / longestSide, 3.2));
    scale = Math.min(scale, MAX_ZOOM, (size.width * 0.8) / booth.width, (freeHeight * 0.8) / booth.height);
    scale = Math.max(scale, minZoom);

    animateTo({
      scale,
      x: size.width / 2 - (booth.x + booth.width / 2) * scale,
      y: freeHeight / 2 - (booth.y + booth.height / 2) * scale,
    });
  }

  // --- Touch and mouse: one finger drags, two fingers pinch, a tap selects ---

  const pointers = new Map(); // pointer id -> position inside the map element
  let drag = null;            // where a one-finger drag started
  let pinch = null;           // distance and view when a pinch started
  let dragDistance = 0;
  let lastTap = { id: null, time: 0 };

  function positionInMap(event) {
    const box = mapElement.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  const isMapControl = (element) => Boolean(element && element.closest && element.closest(".card, .zoom"));

  function onPointerDown(event) {
    if (isMapControl(event.target)) return;
    cancelAnimationFrame(animationFrame);
    pointers.set(event.pointerId, positionInMap(event));

    if (pointers.size === 1) {
      drag = { startX: event.clientX, startY: event.clientY, viewX: view.x, viewY: view.y };
      dragDistance = 0;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = {
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        scale: view.scale,
        centreX: (a.x + b.x) / 2,
        centreY: (a.y + b.y) / 2,
        viewX: view.x,
        viewY: view.y,
      };
      dragDistance = Infinity; // a pinch never counts as a tap
    }
    try {
      mapElement.setPointerCapture(event.pointerId);
    } catch (error) {
      // Not every browser allows capture here; dragging still works without it.
    }
  }

  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, positionInMap(event));

    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const scale = clamp((pinch.scale * distance) / pinch.distance, minZoom, MAX_ZOOM);
      const change = scale / pinch.scale;
      view.scale = scale;
      view.x = (a.x + b.x) / 2 - (pinch.centreX - pinch.viewX) * change;
      view.y = (a.y + b.y) / 2 - (pinch.centreY - pinch.viewY) * change;
      applyView();
    } else if (drag) {
      const movedX = event.clientX - drag.startX;
      const movedY = event.clientY - drag.startY;
      dragDistance = Math.max(dragDistance, Math.hypot(movedX, movedY));
      if (dragDistance > DRAG_THRESHOLD) {
        mapElement.classList.add("dragging");
        view.x = drag.viewX + movedX;
        view.y = drag.viewY + movedY;
        applyView();
      }
    }
  }

  function onPointerUp(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);

    if (pointers.size === 0) {
      mapElement.classList.remove("dragging");
      const wasTap = event.type === "pointerup" && drag && dragDistance <= DRAG_THRESHOLD;
      if (wasTap) onTap(event.clientX, event.clientY);
      drag = null;
      pinch = null;
    } else if (pointers.size === 1) {
      // One finger lifted from a pinch: carry on as a drag with the other.
      const [remaining] = [...pointers.values()];
      const box = mapElement.getBoundingClientRect();
      pinch = null;
      drag = { startX: remaining.x + box.left, startY: remaining.y + box.top, viewX: view.x, viewY: view.y };
      dragDistance = Infinity;
    }
  }

  function onTap(clientX, clientY) {
    const target = document.elementFromPoint(clientX, clientY);
    const group = target && target.closest ? target.closest(".booth") : null;
    const booth = group ? boothById.get(group.dataset.id) : null;

    if (!booth || isHold(booth)) {
      if (!isMapControl(target)) selectBooth(null);
      return;
    }

    const now = Date.now();
    const isDoubleTap = lastTap.id === booth.number && now - lastTap.time < DOUBLE_TAP_MS;
    if (isDoubleTap) {
      lastTap = { id: null, time: 0 };
      advanceStatus(booth);
    } else {
      lastTap = { id: booth.number, time: now };
      selectBooth(booth.number);
    }
  }

  // Double-tap: nothing -> to visit -> visited. A visited booth stays visited
  // so a stray double-tap cannot undo it.
  function advanceStatus(booth) {
    const id = booth.number;
    if (state.visited[id]) return;
    if (state.toVisit[id]) state.visited[id] = Date.now();
    else state.toVisit[id] = Date.now();
    saveState();
    renderAll();
    if (selectedId === id) renderCard();
  }

  function onWheel(event) {
    if (event.target.closest(".card")) return;
    event.preventDefault();
    const point = positionInMap(event);
    // Trackpad pinches arrive as wheel events with ctrlKey set and small deltas.
    const speed = event.ctrlKey ? 0.012 : 0.0018;
    zoomAt(point.x, point.y, Math.exp(-event.deltaY * speed));
  }

  function setUpPanAndZoom() {
    mapElement.addEventListener("pointerdown", onPointerDown);
    mapElement.addEventListener("pointermove", onPointerMove);
    mapElement.addEventListener("pointerup", onPointerUp);
    mapElement.addEventListener("pointercancel", onPointerUp);
    mapElement.addEventListener("wheel", onWheel, { passive: false });

    const zoomFromCentre = (factor) => zoomAt(mapSize().width / 2, mapSize().height / 2, factor);
    $("zoomIn").addEventListener("click", () => zoomFromCentre(1.5));
    $("zoomOut").addEventListener("click", () => zoomFromCentre(1 / 1.5));
    $("zoomFit").addEventListener("click", showWholeFloor);

    // Refit after a real change of width (rotation, window resize), but not
    // when the on-screen keyboard only changes the height.
    let lastWidth = mapSize().width;
    window.addEventListener("resize", () => {
      minZoom = fitScale() * 0.7;
      const width = mapSize().width;
      if (Math.abs(width - lastWidth) > 40) {
        lastWidth = width;
        showWholeFloor();
      } else {
        applyView();
      }
    });
  }

  /* ------------------------------------------------------------------------
     6. Selecting a booth and the details card
     ------------------------------------------------------------------------ */

  let selectedId = null;

  // Selects a booth and opens its card. Pass null to close the card.
  // With moveMap, the map also travels to the booth.
  function selectBooth(id, { moveMap = false } = {}) {
    if (selectedId) boothParts.get(selectedId).group.classList.remove("selected", "pulse");
    selectedId = id;

    if (!id) {
      $("card").hidden = true;
      return;
    }

    $("hint").hidden = true;
    const { group } = boothParts.get(id);
    group.classList.add("selected");
    svg.appendChild(group); // draw it last so its outline sits on top
    $("cardRenameRow").hidden = true;
    renderCard();

    if (moveMap) {
      setListOpen(false);
      requestAnimationFrame(() => {
        moveToBooth(boothById.get(id));
        group.getBoundingClientRect(); // restart the pulse animation
        group.classList.add("pulse");
      });
    }
  }

  function boothTitle(booth) {
    return nameOf(booth) || (booth.type === "room" ? `Meeting room ${booth.number}` : `Booth ${booth.number}`);
  }

  function boothSubtitle(booth) {
    if (booth.type === "room") return `Premium meeting room ${booth.number}`;
    return booth.type === "aws" ? `Booth ${booth.number}, AWS area` : `Booth ${booth.number}`;
  }

  function renderCard() {
    const booth = boothById.get(selectedId);
    if (!booth) return;
    const id = booth.number;

    $("card").hidden = false;
    $("cardName").textContent = boothTitle(booth);
    $("cardSub").textContent = boothSubtitle(booth);

    const tile = $("cardTile");
    tile.textContent = initials(boothTitle(booth));
    paintField(tile, booth.field);

    // The field first, then the booth's tags. Tapping one shows every match.
    const tagRow = $("cardTags");
    tagRow.replaceChildren();
    tagRow.hidden = !booth.field;
    if (booth.field) {
      [booth.field, ...(booth.tags || [])].forEach((label, index) => {
        const button = createElement("button", index === 0 ? "tag field" : "tag", label);
        button.type = "button";
        button.setAttribute("aria-label", `Show every booth tagged ${label}`);
        paintField(button, booth.field);
        button.addEventListener("click", () => showTag(label));
        tagRow.appendChild(button);
      });
    }

    $("cardToVisit").setAttribute("aria-pressed", String(Boolean(state.toVisit[id])));
    $("cardVisited").setAttribute("aria-pressed", String(Boolean(state.visited[id])));
    $("cardFollowUp").setAttribute("aria-pressed", String(Boolean(state.followUp[id])));

    // Do not overwrite the note while the user is typing in it.
    if (document.activeElement !== $("cardNote")) $("cardNote").value = state.notes[id] || "";
    $("cardEdit").textContent = nameOf(booth) ? "Edit name" : "Name this booth";
  }

  // Turns one of toVisit / visited / followUp on or off for the selected booth.
  function toggleStatus(kind) {
    if (!selectedId) return;
    if (state[kind][selectedId]) delete state[kind][selectedId];
    else state[kind][selectedId] = Date.now();
    saveState();
    renderAll();
    renderCard();
  }

  function saveRename() {
    if (!selectedId) return;
    const booth = boothById.get(selectedId);
    const name = $("cardRename").value.trim();
    if (!name || name === booth.name) delete state.names[selectedId];
    else state.names[selectedId] = name;
    saveState();
    drawBoothName(booth);
    renderAll();
    renderCard();
  }

  function setUpCard() {
    $("cardToVisit").addEventListener("click", () => toggleStatus("toVisit"));
    $("cardVisited").addEventListener("click", () => toggleStatus("visited"));
    $("cardFollowUp").addEventListener("click", () => toggleStatus("followUp"));
    $("cardClose").addEventListener("click", () => selectBooth(null));

    // Save the note shortly after typing stops.
    let noteTimer = null;
    $("cardNote").addEventListener("input", (event) => {
      if (!selectedId) return;
      const note = event.target.value.trim();
      if (note) state.notes[selectedId] = note;
      else delete state.notes[selectedId];
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => {
        saveState();
        renderList();
      }, 500);
    });

    $("cardEdit").addEventListener("click", () => {
      const row = $("cardRenameRow");
      row.hidden = !row.hidden;
      if (!row.hidden) {
        $("cardRename").value = nameOf(boothById.get(selectedId));
        $("cardRename").focus();
      }
    });
    $("cardRename").addEventListener("change", saveRename);
    $("cardRename").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      saveRename();
      $("cardRenameRow").hidden = true;
      event.target.blur();
    });
  }

  /* ------------------------------------------------------------------------
     7. Search, filters and the list
     ------------------------------------------------------------------------ */

  let statusFilter = "all";  // all | toVisit | visited | followUp
  let searchText = "";
  let exactTag = false;      // true when the search came from tapping a tag

  function matchesSearch(booth) {
    if (!searchText) return true;
    const tags = booth.tags || [];
    if (exactTag) return booth.field === searchText || tags.includes(searchText);

    const query = searchText.toLowerCase();
    const contains = (text) => (text || "").toLowerCase().includes(query);
    return (
      contains(boothTitle(booth)) ||
      booth.number.toLowerCase().startsWith(query) ||
      contains(booth.field) ||
      tags.some(contains) ||
      contains(state.notes[booth.number])
    );
  }

  function matchesStatusFilter(booth) {
    switch (statusFilter) {
      case "toVisit": return isToVisit(booth);
      case "visited": return isVisited(booth);
      case "followUp": return needsFollowUp(booth);
      default: return true;
    }
  }

  // Shows every booth with a field or tag, across the whole floor.
  function showTag(label) {
    exactTag = true;
    searchText = label;
    $("search").value = label;
    selectBooth(null);
    setListOpen(false);
    renderMap();
    renderList();
    showWholeFloor();
  }

  // Updates each booth's status classes, symbol and search highlight.
  function renderMap() {
    for (const booth of BOOTHS) {
      const { group, markText } = boothParts.get(booth.number);
      group.classList.toggle("visited", isVisited(booth));
      group.classList.toggle("to-visit", isToVisit(booth));
      group.classList.toggle("follow-up", needsFollowUp(booth));
      group.classList.toggle("match", Boolean(searchText) && !isHold(booth) && matchesSearch(booth));
      markText.textContent = statusSymbol(booth);
    }
    for (const filter of ["toVisit", "visited", "followUp"]) {
      svg.classList.toggle(`filter-${filter}`, statusFilter === filter);
    }
    svg.classList.toggle("searching", Boolean(searchText));
  }

  function listRow(booth) {
    const visited = isVisited(booth);
    const toVisit = isToVisit(booth);
    const followUp = needsFollowUp(booth);
    const statusClass = visited ? " visited" : toVisit ? " to-visit" : followUp ? " follow-up" : "";

    const button = createElement("button", "list-item" + statusClass);
    button.type = "button";

    const status = createElement("span", "status", visited ? "✓" : toVisit ? "★" : followUp ? "⚑" : "");
    status.setAttribute("aria-hidden", "true");

    let label = boothTitle(booth);
    if (booth.type === "room" && nameOf(booth)) label += " meeting room";
    if (followUp && (visited || toVisit)) label = "⚑ " + label;
    if (state.notes[booth.number]) label += " — " + state.notes[booth.number];
    const name = createElement("span", "name", label);

    const dot = createElement("i", booth.field ? "dot" : "dot none");
    if (booth.field) paintField(dot, booth.field);

    const number = createElement("span", "number", nameOf(booth) ? booth.number : "");

    const spoken = [boothTitle(booth), `booth ${booth.number}`];
    if (visited) spoken.push("visited");
    else if (toVisit) spoken.push("to visit");
    if (followUp) spoken.push("follow up");
    button.setAttribute("aria-label", spoken.join(", "));

    button.append(status, name, dot, number);
    button.addEventListener("click", () => selectBooth(booth.number, { moveMap: true }));

    const item = document.createElement("li");
    item.appendChild(button);
    return item;
  }

  function emptyListMessage() {
    if (searchText) return `No booth matches “${searchText}”. Try part of the name or the booth number.`;
    if (statusFilter === "followUp") return "No follow-ups yet. Tap a booth and choose Follow up to flag it.";
    if (statusFilter === "toVisit") return "Nothing planned yet. Tap a booth on the map and choose To visit.";
    return "No visits yet. Tap a booth and choose Visited once you’ve stopped by.";
  }

  function renderList() {
    const rows = BOOTHS
      .filter((booth) => !isHold(booth) && matchesSearch(booth) && matchesStatusFilter(booth))
      .sort((a, b) => boothTitle(a).localeCompare(boothTitle(b), undefined, { numeric: true, sensitivity: "base" }));

    $("listItems").replaceChildren(...rows.map(listRow));
    $("listEmpty").hidden = rows.length > 0;
    if (!rows.length) $("listEmpty").textContent = emptyListMessage();
  }

  function renderCounts() {
    const visited = BOOTHS.filter(isVisited).length;
    const toVisit = BOOTHS.filter(isToVisit).length;
    const followUp = BOOTHS.filter(needsFollowUp).length;
    $("countVisited").textContent = visited;
    $("countToVisit").textContent = toVisit;
    $("countFollowUp").textContent = followUp;
    $("tally").textContent = visited || toVisit ? `${visited} visited, ${toVisit} to go` : "";
  }

  function renderAll() {
    renderMap();
    renderList();
    renderCounts();
  }

  // On a phone the list covers the map; on a wide screen it is always shown.
  function setListOpen(open) {
    app.classList.toggle("list-open", open);
    $("listButton").setAttribute("aria-expanded", String(open));
    $("listButton").textContent = open ? "Map" : "List";
  }

  function setUpSearchAndFilters() {
    const filterChips = [...document.querySelectorAll(".chip[data-filter]")];
    for (const chip of filterChips) {
      chip.addEventListener("click", () => {
        statusFilter = chip.dataset.filter;
        for (const other of filterChips) other.setAttribute("aria-pressed", String(other === chip));
        renderMap();
        renderList();
      });
    }

    $("listButton").addEventListener("click", () => {
      setMenuOpen(false);
      setListOpen(!app.classList.contains("list-open"));
    });

    $("search").addEventListener("input", (event) => {
      exactTag = false;
      searchText = event.target.value.trim();
      if (searchText) setListOpen(true);
      renderMap();
      renderList();
    });
    // Enter jumps to the first result.
    $("search").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const first = document.querySelector("#listItems .list-item");
      if (first) {
        first.click();
        event.target.blur();
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. Colour by field
     ------------------------------------------------------------------------ */

  // Fields that have at least one booth, largest first, "Untagged" last.
  const fieldCounts = new Map();
  for (const booth of BOOTHS) {
    if (!isHold(booth)) fieldCounts.set(fieldOf(booth), (fieldCounts.get(fieldOf(booth)) || 0) + 1);
  }
  const fields = [...fieldCounts.keys()].sort(
    (a, b) => (a === UNTAGGED) - (b === UNTAGGED) || fieldCounts.get(b) - fieldCounts.get(a)
  );

  function fieldChip(field) {
    const chip = createElement("button", "chip field-chip");
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(!settings.hiddenFields[field]));
    chip.append(document.createElement("i"), `${field} `, createElement("b", "", fieldCounts.get(field)));
    paintField(chip, field);
    chip.addEventListener("click", () => {
      if (settings.hiddenFields[field]) delete settings.hiddenFields[field];
      else settings.hiddenFields[field] = true;
      saveSettings();
      renderFields();
    });
    return chip;
  }

  function renderFields() {
    const on = settings.colourByField;
    $("colourByField").setAttribute("aria-pressed", String(on));
    svg.classList.toggle("by-field", on);

    const row = $("fields");
    row.hidden = !on;
    row.replaceChildren();
    if (on) {
      const anyHidden = fields.some((field) => settings.hiddenFields[field]);
      const toggleAll = createElement("button", "chip", anyHidden ? "Show all" : "Hide all");
      toggleAll.type = "button";
      toggleAll.addEventListener("click", () => {
        settings.hiddenFields = anyHidden ? {} : Object.fromEntries(fields.map((field) => [field, true]));
        saveSettings();
        renderFields();
      });
      row.append(toggleAll, ...fields.map(fieldChip));
    }

    for (const booth of BOOTHS) {
      const hidden = on && !isHold(booth) && Boolean(settings.hiddenFields[fieldOf(booth)]);
      boothParts.get(booth.number).group.classList.toggle("field-off", hidden);
    }
    // The extra row changes the map's height, so re-check its position.
    requestAnimationFrame(applyView);
  }

  /* ------------------------------------------------------------------------
     9. Export, restore and reset
     ------------------------------------------------------------------------ */

  const STATE_KEYS = ["toVisit", "visited", "followUp", "names", "notes"];
  const toIsoTime = (time) => (typeof time === "number" && time > 1e11 ? new Date(time).toISOString() : null);
  const showMenuMessage = (text) => { $("menuMessage").textContent = text; };

  // The export lists every booth the user touched, in a form that is easy to
  // read or hand to an assistant, plus the raw state so it can be restored.
  function buildExport() {
    const counts = { visited: 0, toVisit: 0, followUp: 0, withNotes: 0 };
    const rows = [];

    for (const booth of BOOTHS) {
      const id = booth.number;
      const touched = STATE_KEYS.some((key) => state[key][id]);
      if (!touched) continue;

      if (isVisited(booth)) counts.visited++;
      else if (isToVisit(booth)) counts.toVisit++;
      if (needsFollowUp(booth)) counts.followUp++;
      if (state.notes[id]) counts.withNotes++;

      rows.push({
        booth: id,
        name: nameOf(booth),
        type: booth.type === "room" ? "meeting room" : booth.type === "aws" ? "AWS area" : "exhibitor",
        field: booth.field || null,
        tags: booth.tags || [],
        wantToVisit: Boolean(state.toVisit[id]),
        visited: Boolean(state.visited[id]),
        visitedAt: toIsoTime(state.visited[id]),
        followUp: Boolean(state.followUp[id]),
        note: state.notes[id] || "",
      });
    }

    // Visited booths first, in the order they were visited.
    rows.sort((a, b) => (a.visitedAt || "z").localeCompare(b.visitedAt || "z") || a.name.localeCompare(b.name));

    return JSON.stringify({
      app: "reinvent-2026-expo-map",
      format: 2,
      event: "AWS re:Invent 2026, Level 2 Expo",
      exportedAt: new Date().toISOString(),
      counts,
      booths: rows,
      state,
    }, null, 2);
  }

  // Last resort when the browser blocks both saving and copying.
  function showExportText(text, reason) {
    const box = $("exportBox");
    box.hidden = false;
    box.value = text;
    box.focus();
    box.select();
    showMenuMessage(`${reason} The notes are in the box below: select all, copy, and paste them into a chat or a text file.`);
  }

  function exportToFile() {
    const text = buildExport();
    try {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = createElement("a");
      link.href = url;
      link.download = EXPORT_FILE_NAME;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showMenuMessage(`Export started as ${EXPORT_FILE_NAME}. If no file appears in your downloads, use Copy notes instead.`);
    } catch (error) {
      showExportText(text, "This browser blocked the download.");
    }
  }

  function exportToClipboard() {
    const text = buildExport();
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      showExportText(text, "This browser can’t copy automatically.");
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => showMenuMessage("Copied. Paste it into a chat with Claude for a summary."),
      () => showExportText(text, "Copying was blocked.")
    );
  }

  // Merges an exported file into the current marks; the file wins on conflicts.
  function restoreFromFile(file) {
    const reader = new FileReader();
    reader.onerror = () => showMenuMessage("That file couldn’t be read.");
    reader.onload = () => {
      let restored;
      try {
        const parsed = JSON.parse(String(reader.result));
        restored = cleanState(parsed && parsed.state ? parsed.state : parsed);
      } catch (error) {
        showMenuMessage("That file isn’t a notes export from this map.");
        return;
      }
      if (!STATE_KEYS.some((key) => Object.keys(restored[key]).length)) {
        showMenuMessage("That file has no marks or notes in it.");
        return;
      }
      for (const key of STATE_KEYS) Object.assign(state[key], restored[key]);
      saveState();
      BOOTHS.forEach(drawBoothName);
      renderAll();
      if (selectedId) renderCard();
      showMenuMessage("Restored. Marks and notes from the file were merged with what was already here.");
    };
    reader.readAsText(file);
  }

  function clearEverything() {
    state = emptyState();
    saveState();
    BOOTHS.forEach(drawBoothName);
    renderAll();
    if (selectedId) renderCard();
  }

  /* ------------------------------------------------------------------------
     10. Menu
     ------------------------------------------------------------------------ */

  function setMenuOpen(open) {
    $("menu").hidden = !open;
    $("menuButton").setAttribute("aria-expanded", String(open));
    if (open) setListOpen(false);
  }

  function setUpMenu() {
    $("menuButton").addEventListener("click", () => setMenuOpen($("menu").hidden));
    $("menuClose").addEventListener("click", () => setMenuOpen(false));

    $("exportSave").addEventListener("click", exportToFile);
    $("exportCopy").addEventListener("click", exportToClipboard);

    $("restoreButton").addEventListener("click", () => $("restoreFile").click());
    $("restoreFile").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = ""; // so the same file can be chosen again
      if (file) restoreFromFile(file);
    });

    // Clearing needs a second tap within four seconds.
    const clearButton = $("clearButton");
    const clearLabel = clearButton.textContent;
    let armed = false;
    let disarmTimer = null;
    clearButton.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        clearButton.textContent = "Tap again to clear every mark, note and name";
        disarmTimer = setTimeout(() => {
          armed = false;
          clearButton.textContent = clearLabel;
        }, 4000);
        return;
      }
      clearTimeout(disarmTimer);
      armed = false;
      clearButton.textContent = clearLabel;
      clearEverything();
    });
  }

  /* ------------------------------------------------------------------------
     11. Start-up
     ------------------------------------------------------------------------ */

  svg.setAttribute("viewBox", `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`);
  drawLandmarks();
  BOOTHS.forEach(drawBooth);

  setUpPanAndZoom();
  setUpCard();
  setUpSearchAndFilters();
  setUpMenu();
  $("colourByField").addEventListener("click", () => {
    settings.colourByField = !settings.colourByField;
    saveSettings();
    renderFields();
  });

  showWholeFloor();
  renderAll();
  renderFields();

  // When served from a website, keep a copy for offline use (see sw.js).
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
