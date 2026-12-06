# Tail Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Дать редактирование хвостов речевых баблов в редакторе: ручки изгибов, авто-изгиб, добавление и удаление хвостов, панель параметров хвоста и запрет затаскивать кончик внутрь корпуса.

**Architecture:** Правится только редактор (`web/project/editor-shell.js`, `web/project-editor.html`) и тесты. Ядро `web/project/bubble-tail-core.js`, зеркало `speech_bubble_forge/bubble_tail.py`, `speech_bubble_forge/renderer.py`, эталон `tests/bubble_tail_geometry.json` и `web/project/project-schema.js` не меняются: авто-изгиб считает редактор и хранит результат в `bends[0]`, а экспортёр рисует уже сохранённую модель. Спека: `docs/superpowers/specs/2026-12-06-bubble-tail-editing-design.md`.

**Tech Stack:** JavaScript (один файл редактора на Canvas 2D), Playwright для браузерных смоуков, Python 3.12 + Pillow для теста экспортёра, pytest.

## Global Constraints

- Ветка `feature/bubble-tail-editing`, база `709dbbd`. Коммиты только по путям: `git add -- <пути>`, затем `git diff --cached --name-status`, затем `git commit -m "<сообщение>" -- <пути>`. Без `git add -A`, `--amend`, rebase и push.
- Чужой файл `web/assets/shapes/comic_emerald_panel_soft.svg` стоит в индексе (статус `AM`) и в коммиты не попадает. Чужие изменения в рабочем дереве (`web/assets/shapes/manifest.json`, `.idea/`, `MERGE_REQUEST.md`, `cOLB8iQ.gif`, `config/`, `tools/dev_server.py`, «Новый текстовый документ.txt») не трогать.
- Не менять: `web/project/bubble-tail-core.js`, `speech_bubble_forge/bubble_tail.py`, `speech_bubble_forge/renderer.py`, `tests/bubble_tail_geometry.json`, `web/project/project-schema.js`, `web/speech-bubble-editor.html`, `tools/validate_repo.py`.
- Эталон `tests/bubble_tail_geometry.json` не переснимать: `node tests/bubble_tail_core_test.cjs --write` не запускать.
- Гейт `tools/validate_repo.py --browser` остаётся зелёным; `SKIP` в выводе недопустим.
- Окружение для смоуков и гейта в PowerShell:
  `$env:NODE_PATH = Join-Path $env:TEMP "sbe-browser\node_modules"`
  `$env:PYTHON = Join-Path $env:TEMP "sbe-venv\Scripts\python.exe"`
- Формат файлов: UTF-8 без BOM, LF. Отступы в `web/project/editor-shell.js` — 4 пробела на уровне функции и 2 пробела внутри тела (как у `tailShapes`); в `tests/*.cjs` — 2 пробела; в Python — 4 пробела.
- Язык: код, идентификаторы и сообщения коммитов — английский; комментарии в `editor-shell.js` — английские; отчёты — русский.
- Числа из спеки обязательны: радиус ручки кончика `10 / zoom` (попадание `28 / zoom`), радиус ручки изгиба `7 / zoom` (попадание `20 / zoom`), попадание по оси `12 / zoom`, зажим координат `[-2, 3]`, округление до `0.001`, предел 16 изгибов, сдвиг авто-изгиба 20 % длины отрезка «выход → кончик», порог `custom` `0.001`, порядок сторон для «+ Хвост» `bottom-left`, `bottom-right`, `top-right`, `top-left`, `right`, `left`, минимальное расстояние `0.5`.
- Существующие проверки хвостов перенастраиваются под новую геометрию, но не ослабляются.
- Модель: `item.tails[i].auto_curve` — необязательное поле; ядро и экспортёр его игнорируют.
- Один вызов `BubbleTailCore.buildTail` на хвост за кадр в статическом кадре; при ресайзе бабла с включённым авто-изгибом добавляется один вызов на каждый пересчитываемый хвост. Время кадра для 10 баблов с хвостами не выше 72–76 мс для статического кадра и одиночного ресайза; групповой ресайз с авто-изгибом — осознанное исключение (решение человека от 2026-12-07).

---

### Task 1: Состояние хвоста, ручки кончиков и изгибов, ось, кэш геометрии

**Files:**
- Modify: `web/project/editor-shell.js` (объект `state` строка 193; `setSelection` строка 1350; `visualTailPoint` строка 1417; `tailShapes` строки 1514–1520; `findTailHandle` строка 1952; отрисовка ручки в `renderCanvas` строка 2636; `pointerdown` строки 2953–2964; `pointermove` строка 2977)
- Test: `tests/bubble_tail_browser_smoke.cjs`

**Interfaces:**
- Consumes: `BubbleTailCore.normalizeTail(tail, w, h)` → `{ tip, bends, baseW, tipW, taper, fillet, style }`; `BubbleTailCore.buildTail(tail, w, h, inside)` → `{ polygons, circles, axis, exit }`, где `axis` — массив `[x, y]` в логических единицах коробки; `localToVisual(item, x, y)` и `visualToLocal(item, point)` (доли коробки); `bubbleBodyInside(item, w, h)` → `(x, y) => boolean`; `pushUndo()`, `syncProperties()`, `render()`, `imagePoint(event)`.
- Produces: `state.tailIndex` (активный хвост, по умолчанию `0`) и `state.tailBendIndex` (активный изгиб или `null`); `clampTailIndex(item)`; `tailBends(item, tailIndex)` → `[{ index, x, y }]`; `visualTailPoint(item, tailIndex = 0)`; `visualBendPoint(item, tailIndex, bendIndex)`; `tailAxisPoints(item, tailIndex)` → массив точек документа; `findTailHandle(item, point)` → `{ tailIndex, point }` или `null`; `findTailBendHandle(item, point)` → `{ tailIndex, bendIndex, point }` или `null`; `findTailAxis(item, point)` → `{ tailIndex, sampleIndex, distance, point, outside }` или `null`, где `outside` — `true`, если ближайшая точка оси лежит вне корпуса бабла; `tailGeometry(item, w, h)`, `tailGeometryFor(item, w, h)`, `tailShapes(item, w, h)`; режимы перетаскивания `"tail"` (`{ item, tailIndex }`) и `"tail-bend"` (`{ item, tailIndex, bendIndex }`).

- [ ] **Step 1: Добавить в смоук шесть проверок**

В `tests/bubble_tail_browser_smoke.cjs` перед блоком `(async () => {` добавить шесть функций:

```js
async function bendDrag(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [{ x: 0.3, y: 0.9 }], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = visualBendPoint(item, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, before: { ...item.tails[0].bends[0] }, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 60 * start.ratio, start.screen.y + 20 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { bend: { ...item.tails[0].bends[0] }, activeTail: state.tailIndex, activeBend: state.tailBendIndex };
  }, start.id);
  return { before: start.before, after };
}

async function tipInsideBody(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = visualTailPoint(item, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return {
      id: item.id,
      before: { ...item.tails[0].tip },
      ratio,
      screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio },
      center: { x: rect.left + (item.x + item.w / 2) * ratio, y: rect.top + (item.y + item.h / 2) * ratio },
    };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.center.x, start.center.y, { steps: 8 });
  const inside = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const tip = { ...item.tails[0].tip };
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    return { tip, polygons: tailShapes(item, item.w, item.h).polygons.length, inBody: bubbleBodyInside(item, w, h)(tip.x * w, tip.y * h) };
  }, start.id);
  await page.mouse.move(start.screen.x + 30 * start.ratio, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const outside = await page.evaluate(id => ({ tip: { ...state.elements.find(element => element.id === id).tails[0].tip } }), start.id);
  return { before: start.before, inside, outside };
}

async function axisClickKeepsSelection(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.7)];
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const local = visualToLocal(item, point);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, inBody: bubbleBodyInside(item, w, h)(local.x * w, local.y * h), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.up();
  return page.evaluate(({ id, inBody }) => {
    const item = state.elements.find(element => element.id === id);
    return { inBody, selected: state.selected === id, selection: state.selection.length, tails: item.tails.length };
  }, { id: start.id, inBody: start.inBody });
}

async function axisInsideBodyMovesBubble(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.2)];
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const local = visualToLocal(item, point);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, x: item.x, y: item.y, inBody: bubbleBodyInside(item, w, h)(local.x * w, local.y * h), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 30 * start.ratio, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, x, y, inBody }) => {
    const item = state.elements.find(element => element.id === id);
    return { inBody, selected: state.selected === id, selection: state.selection.length, tails: item.tails.length, moved: Math.abs(item.x - x) + Math.abs(item.y - y) };
  }, { id: start.id, x: start.x, y: start.y, inBody: start.inBody });
}

async function resizeHandleOverAxis(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.5, y: 1.4 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = handlePoints(item).find(handle => handle.name === "s");
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const axisHit = findTailAxis(item, point);
    const local = axisHit ? visualToLocal(item, axisHit.point) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, h: item.h, axisHit: Boolean(axisHit), axisOutside: axisHit ? !bubbleBodyInside(item, w, h)(local.x * w, local.y * h) : false, handle: Boolean(findHandle(item, point)), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, h, axisHit, axisOutside, handle }) => {
    const item = state.elements.find(element => element.id === id);
    return { axisHit, axisOutside, handle, selected: state.selected === id, tails: item.tails.length, grew: item.h - h };
  }, { id: start.id, h: start.h, axisHit: start.axisHit, axisOutside: start.axisOutside, handle: start.handle });
}

async function rotateHandleOverAxis(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.5, y: -0.9 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = rotationHandle(item);
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const axisHit = findTailAxis(item, point);
    const local = axisHit ? visualToLocal(item, axisHit.point) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, rotation: Number(item.rotation) || 0, axisHit: Boolean(axisHit), axisOutside: axisHit ? !bubbleBodyInside(item, w, h)(local.x * w, local.y * h) : false, rotateHandle: Boolean(findRotationHandle(item, point)), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 40 * start.ratio, start.screen.y, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, rotation, axisHit, axisOutside, rotateHandle }) => {
    const item = state.elements.find(element => element.id === id);
    return { axisHit, axisOutside, rotateHandle, selected: state.selected === id, tails: item.tails.length, turned: Math.abs((Number(item.rotation) || 0) - rotation) };
  }, { id: start.id, rotation: start.rotation, axisHit: start.axisHit, axisOutside: start.axisOutside, rotateHandle: start.rotateHandle });
}
```

И перед строкой `assert.deepEqual(pageErrors, []);` добавить проверки:

```js
    const bend = await bendDrag(page);
    assert.ok(Math.abs(bend.after.bend.x - bend.before.x) > 0.01, "изгиб сдвинулся по X");
    assert.ok(Math.abs(bend.after.bend.y - bend.before.y) > 0.01, "изгиб сдвинулся по Y");
    assert.equal(bend.after.activeTail, 0, "активен первый хвост");
    assert.equal(bend.after.activeBend, 0, "активен перетаскиваемый изгиб");

    const tipInside = await tipInsideBody(page);
    assert.equal(tipInside.inside.inBody, false, "кончик не уходит внутрь корпуса");
    assert.ok(tipInside.inside.polygons > 0, "хвост продолжает рисоваться");
    assert.ok(Math.abs(tipInside.outside.tip.x - tipInside.before.x) > 0.01, "после выхода наружу кончик снова двигается");

    const axisClick = await axisClickKeepsSelection(page);
    assert.equal(axisClick.inBody, false, "точка пробы лежит вне корпуса");
    assert.equal(axisClick.selected, true, "нажатие по оси не снимает выделение");
    assert.equal(axisClick.selection, 1, "выделен один элемент");
    assert.equal(axisClick.tails, 1, "хвост на месте");

    const axisInside = await axisInsideBodyMovesBubble(page);
    assert.equal(axisInside.inBody, true, "точка пробы лежит внутри корпуса");
    assert.ok(axisInside.moved > 1, "нажатие по оси внутри корпуса двигает бабл");
    assert.equal(axisInside.selected, true, "нажатие внутри корпуса не снимает выделение");
    assert.equal(axisInside.tails, 1, "хвост на месте");

    const resizeOverAxis = await resizeHandleOverAxis(page);
    assert.equal(resizeOverAxis.axisHit, true, "ручка s лежит на оси хвоста");
    assert.equal(resizeOverAxis.axisOutside, true, "точка оси под ручкой лежит вне корпуса");
    assert.equal(resizeOverAxis.handle, true, "под указателем есть ручка ресайза");
    assert.ok(resizeOverAxis.grew > 1, "ручка ресайза работает поверх оси");
    assert.equal(resizeOverAxis.selected, true, "выделение сохранено");

    const rotateOverAxis = await rotateHandleOverAxis(page);
    assert.equal(rotateOverAxis.axisHit, true, "ручка поворота лежит на оси хвоста");
    assert.equal(rotateOverAxis.axisOutside, true, "точка оси под ручкой лежит вне корпуса");
    assert.equal(rotateOverAxis.rotateHandle, true, "под указателем есть ручка поворота");
    assert.ok(rotateOverAxis.turned > 0.5, "ручка поворота работает поверх оси");
    assert.equal(rotateOverAxis.selected, true, "выделение сохранено");
```

- [ ] **Step 2: Запустить смоук и убедиться, что он падает**

```powershell
$env:NODE_PATH = Join-Path $env:TEMP "sbe-browser\node_modules"
$env:PYTHON = Join-Path $env:TEMP "sbe-venv\Scripts\python.exe"
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается падение на `visualBendPoint is not defined` или `tailAxisPoints is not defined`.

- [ ] **Step 3: Состояние и общие помощники**

В `web/project/editor-shell.js`:

1. В объекте `state` (строка 193) заменить

```js
vectorAddMode: false, drag: null,
```

на

```js
vectorAddMode: false, tailIndex: 0, tailBendIndex: null, drag: null,
```

2. В `setSelection` (строка 1350) заменить конец функции

```js
if(state.selection.length!==1){state.vectorEditId=null;state.vectorAnchorIndex=null;state.vectorAddMode=false;}syncInsertTargetStatus();}
```

на

```js
if(state.selection.length!==1){state.vectorEditId=null;state.vectorAnchorIndex=null;state.vectorAddMode=false;}state.tailIndex=0;state.tailBendIndex=null;syncInsertTargetStatus();}
```

3. Заменить функцию `visualTailPoint` (строка 1417) на четыре функции:

```js
    function clampTailIndex(item){const count=Array.isArray(item?.tails)?item.tails.length:0;return count?Math.max(0,Math.min(count-1,Number(state.tailIndex)||0)):0;}
    function tailBends(item,tailIndex){const tail=Array.isArray(item?.tails)?item.tails[tailIndex]:null;return (Array.isArray(tail?.bends)?tail.bends:[]).map((bend,index)=>({index,x:Number(bend?.x),y:Number(bend?.y)})).filter(entry=>Number.isFinite(entry.x)&&Number.isFinite(entry.y));}
    function visualTailPoint(item,tailIndex=0){const tail=Array.isArray(item?.tails)?item.tails[tailIndex]:null,params=tail&&BubbleTailCore?BubbleTailCore.normalizeTail(tail,item.w,item.h):null;if(!params)return null;return localToVisual(item,params.tip.x,params.tip.y);}
    function visualBendPoint(item,tailIndex,bendIndex){const bend=tailBends(item,tailIndex).find(entry=>entry.index===bendIndex);return bend?localToVisual(item,Math.max(-2,Math.min(3,bend.x)),Math.max(-2,Math.min(3,bend.y))):null;}
```

- [ ] **Step 4: Кэш геометрии на кадр**

Заменить `tailShapes` (строки 1514–1520) на:

```js
    let tailGeometryPass=0;
    const tailGeometryPassCache=new Map();
    function tailGeometry(item,w,h){
      const tails=Array.isArray(item?.tails)?item.tails:null;
      if(!BubbleTailCore||!tails)return [];
      const inside=bubbleBodyInside(item,w,h);
      return tails.map(tail=>BubbleTailCore.buildTail(tail,w,h,inside));
    }
    function tailGeometryFor(item,w,h){
      if(!tailGeometryPass)return tailGeometry(item,w,h);
      let entry=tailGeometryPassCache.get(item);
      if(!entry||entry.w!==w||entry.h!==h||entry.path!==item.path_points){entry={w,h,path:item.path_points,results:tailGeometry(item,w,h)};tailGeometryPassCache.set(item,entry);}
      return entry.results;
    }
    function tailShapes(item,w,h){
      const shapes={polygons:[],circles:[]};
      if(!BubbleTailCore||!Array.isArray(item?.tails))return shapes;
      for(const result of tailGeometryFor(item,w,h)){shapes.polygons.push(...result.polygons);shapes.circles.push(...result.circles);}
      return shapes;
    }
    function tailAxisPoints(item,tailIndex){
      if(!BubbleTailCore||!Array.isArray(item?.tails))return [];
      const w=Math.max(1,Number(item.w)||1),h=Math.max(1,Number(item.h)||1),results=tailGeometryFor(item,w,h),result=results[tailIndex];
      return result?result.axis.map(point=>localToVisual(item,point[0]/w,point[1]/h)):[];
    }
```

В начале тела `renderCanvas()` добавить `tailGeometryPass+=1;tailGeometryPassCache.clear();`, а в самом конце функции — `tailGeometryPass=0;tailGeometryPassCache.clear();`. Вызовы `tailShapes` вне `renderCanvas()` (смоук, миниатюры пресетов) идут мимо кэша, потому что `tailGeometryPass` равен нулю. Кэш сбрасывается при смене кадра, при изменении `w`, `h` и при замене массива `path_points` (сравнивается ссылка).

- [ ] **Step 5: Попадания и отрисовка ручек**

Заменить `findTailHandle` (строка 1952) на три функции:

```js
    function findTailHandle(item,point){if(item.type!=="bubble"||!Array.isArray(item.tails)||!item.tails.length)return null;const radius=28/state.zoom;for(let index=0;index<item.tails.length;index+=1){const handle=visualTailPoint(item,index);if(handle&&Math.hypot(point.x-handle.x,point.y-handle.y)<=radius)return{tailIndex:index,point:handle};}return null;}
    function findTailBendHandle(item,point){if(item.type!=="bubble"||!Array.isArray(item.tails)||!item.tails.length)return null;const radius=20/state.zoom,tailIndex=clampTailIndex(item);for(const bend of tailBends(item,tailIndex)){const handle=localToVisual(item,Math.max(-2,Math.min(3,bend.x)),Math.max(-2,Math.min(3,bend.y)));if(Math.hypot(point.x-handle.x,point.y-handle.y)<=radius)return{tailIndex,bendIndex:bend.index,point:handle};}return null;}
    function findTailAxis(item,point){if(item.type!=="bubble"||!Array.isArray(item.tails)||!item.tails.length)return null;const tailIndex=clampTailIndex(item),axis=tailAxisPoints(item,tailIndex),tolerance=12/state.zoom,w=Math.max(1,Number(item.w)||1),h=Math.max(1,Number(item.h)||1),inside=bubbleBodyInside(item,w,h);let best=null;for(let index=0;index<axis.length-1;index+=1){const a=axis[index],b=axis[index+1],dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy,t=length>0?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/length)):0,x=a.x+dx*t,y=a.y+dy*t,distance=Math.hypot(point.x-x,point.y-y);if(distance<=tolerance&&(!best||distance<best.distance)){const local=visualToLocal(item,{x,y});best={tailIndex,sampleIndex:index+t,distance,point:{x,y},outside:!inside(local.x*w,local.y*h)};}}return best;}
```

Заменить в `renderCanvas()` блок отрисовки ручки кончика (строка 2636, начинается с `if(items.length===1&&selected&&!selected.locked&&selected.type==="bubble"&&Array.isArray(selected.tails)&&selected.tails.length&&!state.vectorEditId){`) на:

```js
      if(items.length===1&&selected&&!selected.locked&&selected.type==="bubble"&&Array.isArray(selected.tails)&&selected.tails.length&&!state.vectorEditId){
        const activeIndex=clampTailIndex(selected),axis=tailAxisPoints(selected,activeIndex);
        if(axis.length>1){ctx.save();ctx.strokeStyle="#4fa3ff";ctx.lineWidth=1/state.zoom;ctx.beginPath();ctx.moveTo(axis[0].x,axis[0].y);for(let index=1;index<axis.length;index+=1)ctx.lineTo(axis[index].x,axis[index].y);ctx.stroke();ctx.restore();}
        for(let index=0;index<selected.tails.length;index+=1){const tip=visualTailPoint(selected,index);if(!tip)continue;ctx.save();ctx.beginPath();ctx.arc(tip.x,tip.y,10/state.zoom,0,Math.PI*2);ctx.fillStyle=index===activeIndex?"#ffd34d":"#fff3b0";ctx.fill();ctx.strokeStyle="#332600";ctx.lineWidth=2/state.zoom;ctx.stroke();ctx.restore();}
        for(const bend of tailBends(selected,activeIndex)){const handle=localToVisual(selected,Math.max(-2,Math.min(3,bend.x)),Math.max(-2,Math.min(3,bend.y)));ctx.save();ctx.beginPath();ctx.arc(handle.x,handle.y,7/state.zoom,0,Math.PI*2);ctx.fillStyle=bend.index===state.tailBendIndex?"#ff7a59":"#4fa3ff";ctx.fill();ctx.strokeStyle="#102a43";ctx.lineWidth=2/state.zoom;ctx.stroke();ctx.restore();}
      }
```

- [ ] **Step 6: Перетаскивание и правило кончика**

В обработчике `pointerdown` (строка 2953):

1. Заменить

```js
tailHandle=canvasSelectionEditable&&items.length===1&&item&&!state.vectorEditId?findTailHandle(item,p):null,
```

на

```js
tailHandle=canvasSelectionEditable&&items.length===1&&item&&!state.vectorEditId?findTailHandle(item,p):null,tailBendHandle=canvasSelectionEditable&&items.length===1&&item&&!state.vectorEditId&&!tailHandle?findTailBendHandle(item,p):null,tailAxisHit=canvasSelectionEditable&&items.length===1&&item&&!state.vectorEditId&&!tailHandle&&!tailBendHandle?findTailAxis(item,p):null,
```

2. Заменить

```js
selectedInteractionHit=emphasisCenterHandle||vectorHandle||frameMoveHandleHit||tailHandle||rotateHandle||handle;
```

на

```js
selectedInteractionHit=emphasisCenterHandle||vectorHandle||frameMoveHandleHit||tailHandle||tailBendHandle||rotateHandle||handle;
```

3. Перед строкой `if(event.altKey){const isolated=findHit(p,true);` вставить

```js
      if(tailAxisHit&&tailAxisHit.outside&&!rotateHandle&&!handle){state.drag=null;event.preventDefault();return;}
```

Перехват срабатывает только вне корпуса: внутри корпуса нажатие по оси доходит до обычного перетаскивания бабла, а ручки ресайза и поворота имеют приоритет над осью.

4. Заменить

```js
      else if(tailHandle){pushUndo();state.drag={mode:"tail",item};}
```

на

```js
      else if(tailHandle){pushUndo();state.tailIndex=tailHandle.tailIndex;state.tailBendIndex=null;state.drag={mode:"tail",item,tailIndex:tailHandle.tailIndex};}
      else if(tailBendHandle){pushUndo();state.tailIndex=tailBendHandle.tailIndex;state.tailBendIndex=tailBendHandle.bendIndex;state.drag={mode:"tail-bend",item,tailIndex:tailBendHandle.tailIndex,bendIndex:tailBendHandle.bendIndex};}
```

В обработчике `pointermove` (строка 2977) заменить

```js
      else if(d.mode==="tail"){const local=visualToLocal(d.item,p),tail=Array.isArray(d.item.tails)?d.item.tails[0]:null;if(tail){tail.tip={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))};}}
```

на

```js
      else if(d.mode==="tail"){const tail=Array.isArray(d.item.tails)?d.item.tails[d.tailIndex]:null;if(tail){const local=visualToLocal(d.item,p),w=Math.max(1,Number(d.item.w)||1),h=Math.max(1,Number(d.item.h)||1),candidate={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))};if(!bubbleBodyInside(d.item,w,h)(candidate.x*w,candidate.y*h))tail.tip=candidate;}}
      else if(d.mode==="tail-bend"){const tail=Array.isArray(d.item.tails)?d.item.tails[d.tailIndex]:null,bend=tail&&Array.isArray(tail.bends)?tail.bends[d.bendIndex]:null;if(bend){const local=visualToLocal(d.item,p);bend.x=Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000));bend.y=Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000));tail.auto_curve=false;}}
```

- [ ] **Step 7: Запустить смоук**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается `bubble_tail_browser_smoke: OK`.

- [ ] **Step 8: Проверить синтаксис**

```powershell
node --check web/project/editor-shell.js
node --check tests/bubble_tail_browser_smoke.cjs
```

- [ ] **Step 9: Коммит**

```powershell
git add -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
git diff --cached --name-status
git commit -m "Edit tail tips and bends on the canvas" -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
```

---

### Task 2: Добавление и удаление изгибов

**Files:**
- Modify: `web/project/editor-shell.js` (новые функции после `findTailAxis`; обработчик `dblclick` строка 2967; обе ветки `Delete` в `keydown` строки 3194 и 3213)
- Test: `tests/bubble_tail_browser_smoke.cjs`

**Interfaces:**
- Consumes: `clampTailIndex`, `tailBends`, `visualBendPoint`, `tailAxisPoints`, `findTailHandle`, `findTailBendHandle`, `findTailAxis`, `visualToLocal`, `pushUndo`, `syncProperties`, `render` из Task 1.
- Produces: `addTailBendAt(item, tailIndex, sampleIndex, point)` → `boolean`; `removeTailBend(item, tailIndex, bendIndex, recordUndo = true)` → `boolean`; `deleteActiveTailBend()` → `boolean`.

- [ ] **Step 1: Добавить в смоук проверку добавления и удаления**

В `tests/bubble_tail_browser_smoke.cjs` перед блоком `(async () => {` добавить:

```js
async function bendAddRemove(page) {
  const setup = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.7)];
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.dblclick(setup.screen.x, setup.screen.y);
  const added = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const handle = item.tails[0].bends.length ? visualBendPoint(item, 0, 0) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return {
      count: item.tails[0].bends.length,
      autoCurve: item.tails[0].auto_curve,
      activeBend: state.tailBendIndex,
      handle: handle ? { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } : null,
    };
  }, setup.id);
  if (added.handle) await page.mouse.dblclick(added.handle.x, added.handle.y);
  const removedByDoubleClick = await page.evaluate(id => state.elements.find(element => element.id === id).tails[0].bends.length, setup.id);
  await page.mouse.dblclick(setup.screen.x, setup.screen.y);
  const readded = await page.evaluate(id => state.elements.find(element => element.id === id).tails[0].bends.length, setup.id);
  await page.keyboard.press("Delete");
  const removedByKey = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { count: item.tails[0].bends.length, elements: state.elements.length, activeBend: state.tailBendIndex };
  }, setup.id);
  return { added, removedByDoubleClick, readded, removedByKey };
}
```

И перед строкой `assert.deepEqual(pageErrors, []);` добавить:

```js
    const bends = await bendAddRemove(page);
    assert.equal(bends.added.count, 1, "двойной клик по оси добавляет изгиб");
    assert.equal(bends.added.autoCurve, false, "добавление изгиба выключает авто-изгиб");
    assert.equal(bends.added.activeBend, 0, "новый изгиб активен");
    assert.equal(bends.removedByDoubleClick, 0, "двойной клик по ручке удаляет изгиб");
    assert.equal(bends.readded, 1, "изгиб добавляется повторно");
    assert.equal(bends.removedByKey.count, 0, "Delete удаляет активный изгиб");
    assert.equal(bends.removedByKey.elements, 1, "Delete не удаляет бабл");
```

- [ ] **Step 2: Запустить смоук и убедиться, что он падает**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается падение на `двойной клик по оси добавляет изгиб` (изгибов 0).

- [ ] **Step 3: Функции добавления и удаления**

В `web/project/editor-shell.js` сразу после `findTailAxis` добавить:

```js
    function addTailBendAt(item,tailIndex,sampleIndex,point){
      const tail=Array.isArray(item?.tails)?item.tails[tailIndex]:null;
      if(!tail)return false;
      const bends=Array.isArray(tail.bends)?tail.bends:[];
      if(bends.length>=16)return false;
      const local=visualToLocal(item,point),bend={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))},segment=Math.max(0,Math.min(bends.length,Math.floor(sampleIndex/24)));
      pushUndo();
      bends.splice(segment,0,bend);
      tail.bends=bends;
      tail.auto_curve=false;
      state.tailIndex=tailIndex;state.tailBendIndex=segment;
      syncProperties();render();
      return true;
    }
    function removeTailBend(item,tailIndex,bendIndex,recordUndo=true){
      const tail=Array.isArray(item?.tails)?item.tails[tailIndex]:null,bends=Array.isArray(tail?.bends)?tail.bends:[];
      if(!tail||bendIndex<0||bendIndex>=bends.length)return false;
      if(recordUndo)pushUndo();
      bends.splice(bendIndex,1);
      tail.bends=bends;
      tail.auto_curve=false;
      state.tailBendIndex=null;
      syncProperties();render();
      return true;
    }
    function deleteActiveTailBend(){
      const item=state.elements.find(element=>element.id===state.selected);
      if(!item||item.type!=="bubble"||item.locked||state.vectorEditId||state.selection.length!==1)return false;
      if(state.tailBendIndex===null||state.tailBendIndex===undefined)return false;
      return removeTailBend(item,clampTailIndex(item),state.tailBendIndex,true);
    }
```

- [ ] **Step 4: Двойной клик**

Заменить обработчик `dblclick` (строка 2967) на:

```js
    canvas.addEventListener("dblclick",event=>{
      if(event.button!==0||imageCropEdit||document.querySelector(".sb-image-crop-dialog"))return;
      const point=imagePoint(event),structuralEditor=activeStructuralEditor();
      const item=state.elements.find(element=>element.id===state.selected);
      if(item&&item.type==="bubble"&&!item.locked&&!state.vectorEditId&&state.selection.length===1&&Array.isArray(item.tails)&&item.tails.length){
        if(findTailHandle(item,point)){event.preventDefault();event.stopPropagation();return;}
        const bendHit=findTailBendHandle(item,point);
        if(bendHit){event.preventDefault();event.stopPropagation();removeTailBend(item,bendHit.tailIndex,bendHit.bendIndex,false);return;}
        const axisHit=findTailAxis(item,point);
        if(axisHit){event.preventDefault();event.stopPropagation();addTailBendAt(item,axisHit.tailIndex,axisHit.sampleIndex,axisHit.point);return;}
      }
      if(structuralEditor?.startImageCropAt?.(point)){event.preventDefault();event.stopPropagation();return;}
      const hit=findHit(point,true);if(!hit||hit.type!=="image"||hit.locked)return;event.preventDefault();event.stopPropagation();setSelection([hit.id],hit.id);syncProperties();startImageCropEdit(hit);
    });
```

Удаление изгиба двойным кликом вызывает `removeTailBend(..., false)`: запись в историю отмены уже сделал `pointerdown` ручки изгиба.

Двойной клик добавляет изгиб по всей оси, включая участок внутри корпуса: `findTailAxis` в этом обработчике не фильтруется по `outside`.

- [ ] **Step 5: Клавиша Delete**

В `keydown` две ветки Delete, и они не одинаковые. Сначала убедиться поиском по файлу (инструмент `grep`, шаблон `event\.key==="Delete"`), что веток ровно две: строки 3194 и 3213.

Первую строку (в ней есть `&&state.selection.length`):

```js
      if(!editing&&(event.key==="Delete"||event.key==="Backspace")&&state.selection.length){event.preventDefault();if(state.vectorEditId&&state.vectorAnchorIndex!==null)deleteVectorPoint();else deleteSelected();return;}
```

заменить на:

```js
      if(!editing&&(event.key==="Delete"||event.key==="Backspace")&&state.selection.length){event.preventDefault();if(state.vectorEditId&&state.vectorAnchorIndex!==null)deleteVectorPoint();else if(!deleteActiveTailBend())deleteSelected();return;}
```

Вторую строку (без `&&state.selection.length`):

```js
      if(!editing&&(event.key==="Delete"||event.key==="Backspace")){event.preventDefault();if(state.vectorEditId&&state.vectorAnchorIndex!==null)deleteVectorPoint();else deleteSelected();return;}
```

заменить на:

```js
      if(!editing&&(event.key==="Delete"||event.key==="Backspace")){event.preventDefault();if(state.vectorEditId&&state.vectorAnchorIndex!==null)deleteVectorPoint();else if(!deleteActiveTailBend())deleteSelected();return;}
```

`deleteActiveTailBend()` сам возвращает `false`, когда активного изгиба нет или выделен не один бабл, поэтому без активного изгиба Delete удаляет элемент, как раньше.

- [ ] **Step 6: Запустить смоук**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается `bubble_tail_browser_smoke: OK`.

- [ ] **Step 7: Проверить синтаксис**

```powershell
node --check web/project/editor-shell.js
node --check tests/bubble_tail_browser_smoke.cjs
```

- [ ] **Step 8: Коммит**

```powershell
git add -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
git diff --cached --name-status
git commit -m "Add and remove tail bends on the canvas" -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
```

---

### Task 3: Авто-изгиб

**Files:**
- Modify: `web/project/editor-shell.js` (новые функции после `removeTailBend`; `defaultBubble` строки 1157–1165; конец `normalizeLoadedElement`; `applyPresetToItem` строка 1731; `drawPresetThumbnail` строка 1733; `tailPropertyValue` строка 2708; `applyTailSide` строки 3148–3150; `applyPropertyControl` строка 3151; `pointermove` строка 2977 и конец обработчика)
- Test: `tests/bubble_tail_browser_smoke.cjs`

**Interfaces:**
- Consumes: `bubbleBodyInside(item, w, h)`, `BubbleTailCore.buildTail`, `BubbleTailCore.normalizeTail`, `BubbleTailCore.defaultTipForSide`, `BubbleTailCore.DEFAULT_TAIL`, `clampTailIndex(item)`, `PRESET_BY_ID`.
- Produces: `autoBendFor(item, tail)` → `[{ x, y }]` (пустой массив или один изгиб в долях коробки); `refreshAutoTails(item)`; `fillMissingAutoBends(item)`; `markTailsAuto(item)`; `applyTailSide(item, side)` работает с активным хвостом и игнорирует `custom`; `tailPropertyValue(item)` читает активный хвост.

- [ ] **Step 1: Добавить в смоук проверку авто-изгиба и перенастроить список Tail**

В `tests/bubble_tail_browser_smoke.cjs` перед блоком `(async () => {` добавить:

```js
async function autoCurve(page) {
  const fixed = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    refreshAutoTails(item);
    const first = item.tails[0].bends.map(bend => ({ ...bend }));
    item.tails[0].tip = { x: 0.95, y: 1.18 };
    refreshAutoTails(item);
    const second = item.tails[0].bends.map(bend => ({ ...bend }));
    item.tails[0].tip = { x: 0.05, y: 1.18 };
    refreshAutoTails(item);
    renderCanvas();
    const point = visualTailPoint(item, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, first, second, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(fixed.screen.x, fixed.screen.y);
  await page.mouse.down();
  await page.mouse.move(fixed.screen.x + 40 * fixed.ratio, fixed.screen.y + 30 * fixed.ratio, { steps: 6 });
  await page.mouse.up();
  const dragged = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { tip: { ...item.tails[0].tip }, bends: item.tails[0].bends.map(bend => ({ ...bend })), autoCurve: item.tails[0].auto_curve === true };
  }, fixed.id);
  const bendScreen = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const handle = visualBendPoint(item, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return handle ? { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } : null;
  }, fixed.id);
  if (bendScreen) {
    await page.mouse.move(bendScreen.x, bendScreen.y);
    await page.mouse.down();
    await page.mouse.move(bendScreen.x + 30 * fixed.ratio, bendScreen.y - 20 * fixed.ratio, { steps: 6 });
    await page.mouse.up();
  }
  const afterBendDrag = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { bends: item.tails[0].bends.map(bend => ({ ...bend })), autoCurve: item.tails[0].auto_curve === true };
  }, fixed.id);
  return { fixed, dragged, bendScreen, afterBendDrag };
}
```

В функции `tailDropdown` заменить возвращаемый объект `read`:

```js
    return {
      tailCount: item.tails.length,
      tip: item.tails[0] ? { ...item.tails[0].tip } : null,
      polygons: shapes.polygons.length,
      selectValue: document.querySelector("#properties [data-key=\"tail\"]").value,
      point,
      kind,
    };
```

на:

```js
    return {
      tailCount: item.tails.length,
      tip: item.tails[0] ? { ...item.tails[0].tip } : null,
      bends: item.tails[0] ? item.tails[0].bends.map(bend => ({ ...bend })) : [],
      autoCurve: item.tails[0] ? item.tails[0].auto_curve === true : false,
      axis: tailAxisPoints(item, 0).length,
      polygons: shapes.polygons.length,
      selectValue: document.querySelector("#properties [data-key=\"tail\"]").value,
      point,
      kind,
    };
```

Заменить проверку

```js
    assert.equal(dropdown.created.polygons, 26, "хвост из списка даёт 26 многоугольников");
```

на

```js
    assert.equal(dropdown.created.polygons, 50, "хвост из списка с авто-изгибом даёт 50 многоугольников");
    assert.equal(dropdown.created.axis, 49, "ось хвоста из списка содержит 49 точек");
    assert.deepEqual(dropdown.created.bends, [{ x: 0.896, y: 0.994 }], "хвост из списка получает авто-изгиб");
    assert.equal(dropdown.created.autoCurve, true, "новый хвост помечен авто-изгибом");
```

И перед строкой `assert.deepEqual(pageErrors, []);` добавить:

```js
    const auto = await autoCurve(page);
    assert.deepEqual(auto.fixed.first, [{ x: 0.173, y: 1.099 }], "авто-изгиб для нижне-левого кончика");
    assert.deepEqual(auto.fixed.second, [{ x: 0.896, y: 0.994 }], "авто-изгиб следует за кончиком");
    assert.equal(auto.dragged.autoCurve, true, "перетаскивание кончика не выключает авто-изгиб");
    assert.notDeepEqual(auto.dragged.bends, auto.fixed.first, "после перетаскивания кончика изгиб пересчитан");
    assert.ok(auto.bendScreen, "ручка изгиба на месте");
    assert.equal(auto.afterBendDrag.autoCurve, false, "перетаскивание ручки изгиба выключает авто-изгиб");
    assert.notDeepEqual(auto.afterBendDrag.bends, auto.dragged.bends, "ручка изгиба сдвинулась");
```

Числа `{ x: 0.173, y: 1.099 }`, `{ x: 0.896, y: 0.994 }`, 49 и 50 сняты зондом с тем же правилом на бабле `base-oval` 380×245. Если проверка упала на другом числе, правится `autoBendFor`, а не ожидаемое значение: знак и величина сдвига фиксируются в коде и в тесте.

- [ ] **Step 2: Запустить смоук и убедиться, что он падает**

```powershell
$env:NODE_PATH = Join-Path $env:TEMP "sbe-browser\node_modules"
$env:PYTHON = Join-Path $env:TEMP "sbe-venv\Scripts\python.exe"
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается падение на `refreshAutoTails is not defined` или на `хвост из списка с авто-изгибом даёт 50 многоугольников`.

- [ ] **Step 3: Функции авто-изгиба**

В `web/project/editor-shell.js` сразу после `removeTailBend` добавить:

```js
    function tailRound(value){return Math.max(-2,Math.min(3,Math.round(value*1000)/1000));}
    function autoBendFor(item,tail){
      if(!BubbleTailCore||!item||!tail)return [];
      const w=Math.max(1,Number(item.w)||1),h=Math.max(1,Number(item.h)||1),inside=bubbleBodyInside(item,w,h);
      const straight=BubbleTailCore.buildTail({...tail,bends:[]},w,h,inside);
      if(!straight.exit)return [];
      const params=BubbleTailCore.normalizeTail({...tail,bends:[]},w,h);
      if(!params)return [];
      const tipX=params.tip.x*w,tipY=params.tip.y*h,deltaX=tipX-straight.exit[0],deltaY=tipY-straight.exit[1],midX=straight.exit[0]+deltaX/2,midY=straight.exit[1]+deltaY/2;
      const longest=Math.max(Math.abs(deltaX),Math.abs(deltaY)),k=longest?Math.min(Math.abs(deltaX),Math.abs(deltaY))/longest:0;
      return [{x:tailRound((midX+(deltaY/5)*k)/w),y:tailRound((midY-(deltaX/5)*k)/h)}];
    }
    function refreshAutoTails(item){
      if(!Array.isArray(item?.tails))return;
      for(const tail of item.tails)if(tail&&tail.auto_curve===true)tail.bends=autoBendFor(item,tail);
    }
    function fillMissingAutoBends(item){
      if(!Array.isArray(item?.tails))return;
      for(const tail of item.tails)if(tail&&tail.auto_curve===true&&(!Array.isArray(tail.bends)||!tail.bends.length))tail.bends=autoBendFor(item,tail);
    }
    function markTailsAuto(item){
      if(!Array.isArray(item?.tails))return;
      for(const tail of item.tails){if(!tail)continue;tail.auto_curve=true;tail.bends=autoBendFor(item,tail);}
    }
```

Правило: `exit` берётся из прямой оси (`bends: []`), середина — `exit + delta / 2`, сдвиг — `delta / 5`, повёрнутый на 90° (`delta.y`, `−delta.x`) и умноженный на `min(|dx|, |dy|) / max(|dx|, |dy|)`; координаты переводятся в доли коробки, округляются до `0.001` и зажимаются в `[-2, 3]`. Тип элемента функции не проверяют: `markTailsAuto` вызывается и для временного элемента миниатюры пресета.

- [ ] **Step 4: Новые хвосты создаются с авто-изгибом**

1. В `defaultBubble` заменить

```js
      item.path_points=presetPath(preset.path,shapeOptions(item,tuning));
      return item;
```

на

```js
      item.path_points=presetPath(preset.path,shapeOptions(item,tuning));
      markTailsAuto(item);
      return item;
```

2. В `applyPresetToItem` заменить

```js
      if(BubbleTailCore){delete item.tail;delete item.extra_tails;delete item.tail_style;delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;}state.vectorEditId=null;state.vectorAnchorIndex=null;state.vectorAddMode=false;}
```

на

```js
      if(BubbleTailCore){delete item.tail;delete item.extra_tails;delete item.tail_style;delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;markTailsAuto(item);}state.vectorEditId=null;state.vectorAnchorIndex=null;state.vectorAddMode=false;}
```

`markTailsAuto` стоит после `item.path_points=presetPath(...)`, поэтому контур корпуса уже новый.

3. В `drawPresetThumbnail` заменить

```js
canvasElement.width=68*scale;canvasElement.height=40*scale;const mask=document.createElement("canvas");
```

на

```js
canvasElement.width=68*scale;canvasElement.height=40*scale;markTailsAuto(item);const mask=document.createElement("canvas");
```

Миниатюра рисует изогнутый хвост в ту же сторону, что и бабл из пресета. Изгиб считается на временном элементе без `w`/`h` (коробка 1×1), поэтому форма хвоста миниатюры отличается от бабла не более чем на 4,4 % ширины тела — принято решением человека. Модель редактора при этом не меняется: элемент миниатюры временный.

- [ ] **Step 5: Загрузка проекта**

В конце `normalizeLoadedElement` заменить

```js
        normalizeItemNumericValues(item);
      };
```

на

```js
        normalizeItemNumericValues(item);
        if(item.type==="bubble")fillMissingAutoBends(item);
      };
```

Заполняются только отсутствующие изгибы у хвостов с `auto_curve: true`. Уже сохранённый изгиб не пересчитывается: хвост, изменённый вне редактора, остаётся прежним, пока редактор его не пересчитает.

- [ ] **Step 6: Список Tail работает с активным хвостом**

Заменить комментарий и функцию `applyTailSide` (строки 3148–3150):

```js
    // Known warts of the Tail dropdown: a custom tip is shown as the nearest preset and picking that
    // preset again snaps the tip back to it, and picking a side on a bent tail keeps the bend.
    function applyTailSide(item,side){if(!BubbleTailCore)return;if(side==="none"){item.tails=[];return;}const tip=BubbleTailCore.defaultTipForSide(side),preset=PRESET_BY_ID.get(item.preset_id),style=preset?.tail_style==="dots"?"dots":"pointed",tails=Array.isArray(item.tails)?item.tails:[];if(tails.length){tails[0]={...tails[0],tip};item.tails=tails;return;}item.tails=[{tip,bends:[],base_width:BubbleTailCore.DEFAULT_TAIL.base_width,tip_width:BubbleTailCore.DEFAULT_TAIL.tip_width,taper:BubbleTailCore.DEFAULT_TAIL.taper,fillet:BubbleTailCore.DEFAULT_TAIL.fillet,style}];}
```

на

```js
    // The Tail dropdown edits the active tail: "none" removes it, a side snaps its tip to the preset
    // and keeps the bends, and a tail created here starts with an automatic curve.
    function applyTailSide(item,side){
      if(!BubbleTailCore||item?.type!=="bubble"||side==="custom")return;
      const tails=Array.isArray(item.tails)?item.tails:[];
      if(side==="none"){
        if(!tails.length)return;
        tails.splice(clampTailIndex(item),1);item.tails=tails;state.tailIndex=clampTailIndex(item);state.tailBendIndex=null;
        return;
      }
      const tip=BubbleTailCore.defaultTipForSide(side),preset=PRESET_BY_ID.get(item.preset_id),style=preset?.tail_style==="dots"?"dots":"pointed";
      if(tails.length){
        const index=clampTailIndex(item);tails[index]={...tails[index],tip};item.tails=tails;
        if(tails[index].auto_curve===true)tails[index].bends=autoBendFor(item,tails[index]);
        return;
      }
      const tail={tip,bends:[],base_width:BubbleTailCore.DEFAULT_TAIL.base_width,tip_width:BubbleTailCore.DEFAULT_TAIL.tip_width,taper:BubbleTailCore.DEFAULT_TAIL.taper,fillet:BubbleTailCore.DEFAULT_TAIL.fillet,style,auto_curve:true};
      tail.bends=autoBendFor(item,tail);
      item.tails=[tail];state.tailIndex=0;state.tailBendIndex=null;
    }
```

И заменить `tailPropertyValue` (строка 2708):

```js
    function tailPropertyValue(item){const tails=Array.isArray(item?.tails)?item.tails:[];if(!tails.length||!BubbleTailCore)return "none";return BubbleTailCore.presetSideForTip(tails[0].tip);}
```

на

```js
    function tailPropertyValue(item){const tails=Array.isArray(item?.tails)?item.tails:[];if(!tails.length||!BubbleTailCore)return "none";return BubbleTailCore.presetSideForTip(tails[clampTailIndex(item)].tip);}
```

- [ ] **Step 7: Точки пересчёта**

1. В `pointermove` заменить ветку режима `tail` (после Task 1):

```js
      else if(d.mode==="tail"){const tail=Array.isArray(d.item.tails)?d.item.tails[d.tailIndex]:null;if(tail){const local=visualToLocal(d.item,p),w=Math.max(1,Number(d.item.w)||1),h=Math.max(1,Number(d.item.h)||1),candidate={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))};if(!bubbleBodyInside(d.item,w,h)(candidate.x*w,candidate.y*h))tail.tip=candidate;}}
```

на

```js
      else if(d.mode==="tail"){const tail=Array.isArray(d.item.tails)?d.item.tails[d.tailIndex]:null;if(tail){const local=visualToLocal(d.item,p),w=Math.max(1,Number(d.item.w)||1),h=Math.max(1,Number(d.item.h)||1),candidate={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))};if(!bubbleBodyInside(d.item,w,h)(candidate.x*w,candidate.y*h)){tail.tip=candidate;if(tail.auto_curve===true)tail.bends=autoBendFor(d.item,tail);}}}
```

2. Перед концом `pointermove` добавить пересчёт после изменения размеров. Заменить

```js
      if(d.mode==="group-rotate")d.items.forEach(original=>{if(original.item.type==="emphasis_lines")original.item.fit_to_canvas=false;});
      syncProperties();requestRender({canvas:true});
    });
```

на

```js
      if(d.mode==="group-rotate")d.items.forEach(original=>{if(original.item.type==="emphasis_lines")original.item.fit_to_canvas=false;});
      if(d.mode==="resize"&&d.item.type==="bubble")refreshAutoTails(d.item);
      else if(d.mode==="group-resize")d.items.forEach(original=>{if(original.item.type==="bubble")refreshAutoTails(original.item);});
      syncProperties();requestRender({canvas:true});
    });
```

3. В `applyPropertyControl` заменить конец функции

```js
fitTextBox(item,true,preserveManualBox);}return true;}
```

на

```js
fitTextBox(item,true,preserveManualBox);}if(item.type==="bubble"&&(key==="w"||key==="h"))refreshAutoTails(item);return true;}
```

- [ ] **Step 8: Запустить смоук**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается `bubble_tail_browser_smoke: OK`.

- [ ] **Step 9: Проверить синтаксис**

```powershell
node --check web/project/editor-shell.js
node --check tests/bubble_tail_browser_smoke.cjs
```

- [ ] **Step 10: Коммит**

```powershell
git add -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
git diff --cached --name-status
git commit -m "Add automatic tail curves" -- web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
```

---

### Task 4: Панель параметров хвоста

**Files:**
- Modify: `web/project-editor.html` (список Tail в `#bubbleProps`, строка 278), `web/project/editor-shell.js` (новые помощники и `tailPropertyValue` строка 2708; `syncProperties`; `rangeSpecs` строка 2746; `applyPropertyControl` строка 3151; привязка кнопок после строки 3071)
- Test: `tests/bubble_tail_browser_smoke.cjs`

**Interfaces:**
- Consumes: `clampTailIndex(item)`, `autoBendFor(item, tail)`, `applyTailSide(item, side)` из Task 3; `numericPropertyValue`, `normalizeNumericValue`, `numericDisplayValue`, `rangeSpecs`, `pushUndo`, `syncProperties`, `render`, `PRESET_BY_ID`, `BubbleTailCore.DEFAULT_TAIL`.
- Produces: `tailPropertyKeys` (Set); `TAIL_SIDE_ORDER`; `activeTail(item)`; `tailParamValue(item, key)`; `applyTailProperty(item, key, input, normalizeNumber)` → `boolean`; `addTailToItem(item)` → `boolean`; `removeActiveTail(item)` → `boolean`; элементы `#tailProps`, `#tailParams`, `#tailSummary`, `#addTail`, `#removeTail`.

- [ ] **Step 1: Добавить в смоук проверку панели**

В `tests/bubble_tail_browser_smoke.cjs` перед блоком `(async () => {` добавить:

```js
async function tailPanel(page) {
  const setup = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [
      { tip: { x: 0.05, y: 1.18 }, bends: [{ x: 0.173, y: 1.099 }], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true },
      { tip: { x: 0.95, y: 1.18 }, bends: [], base_width: 0.4, tip_width: 0.1, taper: 3, fillet: 0.2, style: "pointed" },
    ];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    syncProperties();
    renderCanvas();
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    const handle = visualTailPoint(item, 1);
    return { id: item.id, ratio, handle: { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } };
  });
  const read = () => page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const shapes = tailShapes(item, item.w, item.h);
    return {
      tailCount: item.tails.length,
      activeTail: state.tailIndex,
      summary: document.getElementById("tailSummary").textContent,
      paramsHidden: document.getElementById("tailParams").hidden,
      removeDisabled: document.getElementById("removeTail").disabled,
      selectValue: document.querySelector("#properties [data-key=\"tail\"]").value,
      baseWidth: document.querySelector("#properties [data-key=\"tail_base_width\"]").value,
      autoChecked: document.querySelector("#properties [data-key=\"tail_auto_curve\"]").checked,
      polygons: shapes.polygons.length,
      circles: shapes.circles.length,
      tails: item.tails.map(tail => ({ tip: { ...tail.tip }, base_width: tail.base_width, tip_width: tail.tip_width, style: tail.style, auto_curve: tail.auto_curve === true, bends: tail.bends.length })),
    };
  }, setup.id);
  const first = await read();
  await page.mouse.click(setup.handle.x, setup.handle.y);
  const second = await read();
  await page.fill("#properties [data-key=\"tail_base_width\"]", "0.5");
  const wide = await read();
  await page.fill("#properties [data-key=\"tail_tip_width\"]", "0.8");
  const clamped = await read();
  await page.selectOption("#properties [data-key=\"tail_style\"]", "dots");
  const dotted = await read();
  await page.check("#properties [data-key=\"tail_auto_curve\"]");
  const auto = await read();
  await page.click("#addTail");
  const added = await read();
  await page.click("#removeTail");
  const removed = await read();
  await page.focus("#properties [data-key=\"tail_base_width\"]");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("0.28");
  const typed = await read();
  await page.keyboard.press("Tab");
  const committed = await read();
  const custom = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    item.tails[state.tailIndex].tip = { x: 0.4, y: 1.3 };
    syncProperties();
    const select = document.querySelector("#properties [data-key=\"tail\"]");
    const option = select.querySelector('option[value="custom"]');
    return { value: select.value, disabled: option ? option.disabled === true : false };
  }, setup.id);
  return { first, second, wide, clamped, dotted, auto, added, removed, typed, committed, custom };
}
```

И перед строкой `assert.deepEqual(pageErrors, []);` добавить:

```js
    const panel = await tailPanel(page);
    assert.equal(panel.first.tailCount, 2, "у бабла два хвоста");
    assert.equal(panel.first.summary, "Tail 1 of 2", "подпись активного хвоста");
    assert.equal(panel.first.paramsHidden, false, "поля хвоста показаны");
    assert.equal(panel.first.removeDisabled, false, "кнопка удаления доступна");
    assert.equal(panel.first.selectValue, "bottom-left", "список Tail показывает сторону первого хвоста");
    assert.equal(panel.first.baseWidth, "0.28", "поле Base Width показывает первый хвост");
    assert.equal(panel.first.autoChecked, true, "галочка авто-изгиба первого хвоста");
    assert.equal(panel.second.activeTail, 1, "нажатие по ручке кончика делает хвост активным");
    assert.equal(panel.second.summary, "Tail 2 of 2", "подпись второго хвоста");
    assert.equal(panel.second.selectValue, "bottom-right", "список Tail показывает сторону второго хвоста");
    assert.equal(panel.second.baseWidth, "0.4", "поле Base Width показывает второй хвост");
    assert.equal(panel.second.autoChecked, false, "у второго хвоста авто-изгиб выключен");
    assert.equal(panel.wide.tails[1].base_width, 0.5, "поле Base Width пишет в активный хвост");
    assert.equal(panel.wide.tails[0].base_width, 0.28, "первый хвост не тронут");
    assert.equal(panel.clamped.tails[1].tip_width, 0.5, "Tip Width зажимается до Base Width");
    assert.equal(panel.dotted.tails[1].style, "dots", "Style пишет стиль активного хвоста");
    assert.equal(panel.dotted.circles, 2, "точки рисуются");
    assert.equal(panel.auto.tails[1].auto_curve, true, "галочка включает авто-изгиб");
    assert.equal(panel.auto.tails[1].bends, 1, "авто-изгиб вычислен");
    assert.equal(panel.added.tailCount, 3, "кнопка + Tail добавляет хвост");
    assert.equal(panel.added.activeTail, 2, "новый хвост активен");
    assert.equal(panel.added.summary, "Tail 3 of 3", "подпись третьего хвоста");
    assert.deepEqual(panel.added.tails[2].tip, { x: 0.95, y: -0.18 }, "новый хвост получает свободную сторону");
    assert.equal(panel.added.tails[2].auto_curve, true, "новый хвост с авто-изгибом");
    assert.equal(panel.added.tails[2].bends, 1, "у нового хвоста вычислен изгиб");
    assert.equal(panel.removed.tailCount, 2, "кнопка − Tail удаляет активный хвост");
    assert.equal(panel.removed.activeTail, 1, "активным остаётся предыдущий хвост");
    assert.equal(panel.removed.summary, "Tail 2 of 2", "подпись после удаления");
    assert.equal(panel.typed.tails[1].tip_width, 0.5, "набор Base Width не трогает Tip Width до фиксации");
    assert.equal(panel.committed.tails[1].base_width, 0.28, "Base Width зафиксирован");
    assert.equal(panel.committed.tails[1].tip_width, 0.28, "после фиксации Tip Width зажат до Base Width");
    assert.equal(panel.custom.value, "custom", "нестандартный кончик показывается как custom");
    assert.equal(panel.custom.disabled, true, "вариант custom недоступен для выбора");
```

- [ ] **Step 2: Запустить смоук и убедиться, что он падает**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается падение на `Cannot read properties of null` (элемента `tailSummary` ещё нет) или на `подпись активного хвоста`.

- [ ] **Step 3: Разметка панели**

В `web/project-editor.html` заменить строку 278

```html
          <label>Tail<select data-key="tail"><option value="none">None</option><option value="top-left">Top Left</option><option value="top-right">Top Right</option><option value="bottom-left">Bottom Left</option><option value="bottom-right">Bottom Right</option><option value="left">Left</option><option value="right">Right</option></select></label>
```

на

```html
          <div id="tailProps">
            <label>Tail<select data-key="tail"><option value="none">None</option><option value="top-left">Top Left</option><option value="top-right">Top Right</option><option value="bottom-left">Bottom Left</option><option value="bottom-right">Bottom Right</option><option value="left">Left</option><option value="right">Right</option><option value="custom" disabled hidden>Custom</option></select></label>
            <div class="toolbar"><button id="addTail" type="button" title="Add another tail to the bubble">+ Tail</button><button id="removeTail" type="button" title="Remove the active tail">− Tail</button></div>
            <div id="tailParams" hidden>
              <div id="tailSummary" class="hint"></div>
              <div class="field"><label>Base Width<input data-key="tail_base_width" type="number" min="0.02" max="1" step="0.01"></label><label>Tip Width<input data-key="tail_tip_width" type="number" min="0" max="1" step="0.01"></label></div>
              <div class="field"><label>Taper<input data-key="tail_taper" type="number" min="0.5" max="6" step="0.1"></label><label>Fillet<input data-key="tail_fillet" type="number" min="0" max="0.5" step="0.01"></label></div>
              <label>Style<select data-key="tail_style"><option value="pointed">Pointed</option><option value="dots">Dots</option></select></label>
              <label class="compact-check"><input data-key="tail_auto_curve" type="checkbox"><span>Auto Curve</span></label>
            </div>
          </div>
```

Вариант `custom` скрыт в списке и недоступен для выбора, но показывается в поле, когда кончик не совпадает с пресетом.

- [ ] **Step 4: Диапазоны полей**

В `rangeSpecs` (строка 2746) заменить конец объекта

```js
length_random:[0,1,.01],width_random:[0,1,.01],spacing_random:[0,1,.01],seed:[0,4294967295,1]};
```

на

```js
length_random:[0,1,.01],width_random:[0,1,.01],spacing_random:[0,1,.01],seed:[0,4294967295,1],tail_base_width:[.02,1,.01],tail_tip_width:[0,1,.01],tail_taper:[.5,6,.1],tail_fillet:[0,.5,.01]};
```

- [ ] **Step 5: Помощники хвоста и вариант custom**

В `web/project/editor-shell.js` перед `tailPropertyValue` добавить:

```js
    const tailPropertyKeys=new Set(["tail_base_width","tail_tip_width","tail_taper","tail_fillet","tail_style","tail_auto_curve"]);
    const TAIL_SIDE_ORDER=["bottom-left","bottom-right","top-right","top-left","right","left"];
    function activeTail(item){return Array.isArray(item?.tails)?item.tails[clampTailIndex(item)]||null:null;}
    function tailParamValue(item,key){
      const tail=activeTail(item);
      if(!tail||!BubbleTailCore)return key==="tail_auto_curve"?false:"";
      if(key==="tail_style")return tail.style==="dots"?"dots":"pointed";
      if(key==="tail_auto_curve")return tail.auto_curve===true;
      const field=key.slice(5),fallback=BubbleTailCore.DEFAULT_TAIL[field]??0;
      return Number.isFinite(Number(tail[field]))?Number(tail[field]):fallback;
    }
    function applyTailProperty(item,key,input,normalizeNumber){
      const tail=activeTail(item);
      if(!tail)return false;
      if(key==="tail_auto_curve"){tail.auto_curve=input.checked===true;if(tail.auto_curve)tail.bends=autoBendFor(item,tail);return true;}
      if(key==="tail_style"){tail.style=input.value==="dots"?"dots":"pointed";return true;}
      const field=key.slice(5),value=numericPropertyValue(key,input.value,tailParamValue(item,key),normalizeNumber);
      if(value===null)return false;
      const baseWidth=field==="base_width"?value:tailParamValue(item,"tail_base_width");
      // Clamp the tip to the base only on commit: intermediate keystrokes ("0" on the way to "0.28") must not erase it.
      if(field==="base_width"&&normalizeNumber===true)tail.tip_width=Math.min(tailParamValue(item,"tail_tip_width"),value);
      tail[field]=field==="tip_width"?Math.min(value,baseWidth):value;
      return true;
    }
    function addTailToItem(item){
      if(!BubbleTailCore||item?.type!=="bubble"||item.locked||state.selection.length!==1)return false;
      const tails=Array.isArray(item.tails)?item.tails:[],preset=PRESET_BY_ID.get(item.preset_id),style=preset?.tail_style==="dots"?"dots":"pointed";
      const free=side=>{const tip=BubbleTailCore.defaultTipForSide(side);return tails.every(tail=>Math.hypot(Number(tail?.tip?.x)-tip.x,Number(tail?.tip?.y)-tip.y)>0.5);};
      const side=TAIL_SIDE_ORDER.find(free)||"bottom-left";
      pushUndo();
      const tail={tip:BubbleTailCore.defaultTipForSide(side),bends:[],base_width:BubbleTailCore.DEFAULT_TAIL.base_width,tip_width:BubbleTailCore.DEFAULT_TAIL.tip_width,taper:BubbleTailCore.DEFAULT_TAIL.taper,fillet:BubbleTailCore.DEFAULT_TAIL.fillet,style,auto_curve:true};
      tail.bends=autoBendFor(item,tail);
      tails.push(tail);item.tails=tails;state.tailIndex=tails.length-1;state.tailBendIndex=null;
      syncProperties();render();
      return true;
    }
    function removeActiveTail(item){
      if(item?.type!=="bubble"||item.locked||state.selection.length!==1||!Array.isArray(item.tails)||!item.tails.length)return false;
      pushUndo();
      item.tails.splice(clampTailIndex(item),1);state.tailIndex=clampTailIndex(item);state.tailBendIndex=null;
      syncProperties();render();
      return true;
    }
```

Кросс-зажим `base_width → tip_width` выполняется только при фиксации (`normalizeNumber === true`, событие `change`): на нажатиях клавиш Tip Width не меняется, иначе промежуточное «0» по дороге к «0.28» обнуляет его навсегда. Зажим Tip Width до Base Width при записи самого Tip Width остаётся. Решение человека по находке ревью Task 4 (план-мандатная, потеря данных на каждом нажатии клавиши).

И заменить `tailPropertyValue` (версия из Task 3):

```js
    function tailPropertyValue(item){const tails=Array.isArray(item?.tails)?item.tails:[];if(!tails.length||!BubbleTailCore)return "none";return BubbleTailCore.presetSideForTip(tails[clampTailIndex(item)].tip);}
```

на

```js
    function tailPropertyValue(item){
      const tail=activeTail(item);
      if(!tail||!BubbleTailCore)return "none";
      const side=BubbleTailCore.presetSideForTip(tail.tip),tipX=Number(tail.tip?.x),tipY=Number(tail.tip?.y);
      if(side==="none"||!Number.isFinite(tipX)||!Number.isFinite(tipY))return "custom";
      const preset=BubbleTailCore.defaultTipForSide(side);
      return Math.abs(preset.x-tipX)>0.001||Math.abs(preset.y-tipY)>0.001?"custom":side;
    }
```

- [ ] **Step 6: Запись в активный хвост**

В `applyPropertyControl` после ветки

```js
else if(key==="tail"&&item.type==="bubble")applyTailSide(item,input.value);
```

добавить

```js
else if(item.type==="bubble"&&tailPropertyKeys.has(key)){if(!applyTailProperty(item,key,input,normalizeNumber))return false;}
```

- [ ] **Step 7: Показать значения активного хвоста**

В `syncProperties` заменить

```js
value=bulkValues?bulkValues[0]:(key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):key==="tail"?tailPropertyValue(item):values?.[key]);
```

на

```js
value=bulkValues?bulkValues[0]:(key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):key==="tail"?tailPropertyValue(item):tailPropertyKeys.has(key)?tailParamValue(item,key):values?.[key]);
```

и заменить

```js
value=key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):values?.[key];
```

на

```js
value=key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):tailPropertyKeys.has(key)?tailParamValue(item,key):values?.[key];
```

и после строки

```js
syncComicTargetControls(item);syncEmphasisCenterGapMaster(item);updateSfxSwatches(item);updateCompactColorSwatches(item);
```

добавить

```js
      const tailParams=document.getElementById("tailParams"),tailSummary=document.getElementById("tailSummary"),removeTailButton=document.getElementById("removeTail"),tailCount=Array.isArray(item.tails)?item.tails.length:0;if(tailParams)tailParams.hidden=!tailCount;if(removeTailButton)removeTailButton.disabled=!tailCount;if(tailSummary)tailSummary.textContent=tailCount?"Tail "+(clampTailIndex(item)+1)+" of "+tailCount:"";
```

- [ ] **Step 8: Кнопки**

После строки 3071

```js
    document.getElementById("deleteVectorPoint").onclick=deleteVectorPoint;
```

добавить

```js
    document.getElementById("addTail").onclick=()=>{const item=state.elements.find(e=>e.id===state.selected);if(item)addTailToItem(item);};
    document.getElementById("removeTail").onclick=()=>{const item=state.elements.find(e=>e.id===state.selected);if(item)removeActiveTail(item);};
```

- [ ] **Step 9: Запустить смоук**

```powershell
node tests/bubble_tail_browser_smoke.cjs
```

Ожидается `bubble_tail_browser_smoke: OK`.

- [ ] **Step 10: Проверить синтаксис**

```powershell
node --check web/project/editor-shell.js
node --check tests/bubble_tail_browser_smoke.cjs
```

- [ ] **Step 11: Коммит**

```powershell
git add -- web/project-editor.html web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
git diff --cached --name-status
git commit -m "Add the tail property panel" -- web/project-editor.html web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs
```

---

### Task 5: Экспортёр, уведомление, гейт и визуальная проверка

**Files:**
- Modify: `tests/test_bubble_tail_renderer.py` (новый тест в конец файла), `THIRD-PARTY-NOTICES.md` (раздел «Bubble tails»)
- Test: `tools/validate_repo.py --browser`; временный скрипт `%TEMP%\sbe-tail-visual-check.cjs` (в репозиторий не попадает)

**Interfaces:**
- Consumes: `renderer._tail_shapes`, `_render`, `CASES` из `tests/test_bubble_tail_renderer.py`; редактор после Task 4.
- Produces: тест `test_auto_curve_flag_does_not_change_the_mask`; обновлённый раздел «Bubble tails».

- [ ] **Step 1: Тест экспортёра**

В конец `tests/test_bubble_tail_renderer.py` добавить:

```python
def test_auto_curve_flag_does_not_change_the_mask():
    entry = next(case for case in CASES if case["name"] == "oval-bent")
    plain = _element(entry)
    flagged = _element(entry)
    flagged["tails"] = [{**entry["tail"], "auto_curve": True}]
    assert renderer._tail_shapes(plain, 1) == renderer._tail_shapes(flagged, 1)
    assert _render([plain]).tobytes() == _render([flagged]).tobytes()
```

- [ ] **Step 2: Запустить тест**

```powershell
& $env:PYTHON -m pytest tests/test_bubble_tail_renderer.py -q
```

Ожидается, что все тесты проходят сразу: экспортёр поле `auto_curve` не читает, тест охраняет это поведение.

- [ ] **Step 3: Уведомление о стороннем коде**

В `THIRD-PARTY-NOTICES.md` заменить абзац

```markdown
The tail geometry ideas — an axis spline through the bubble centre, a base on the body contour with its own width, a taper towards the tip, a fillet where the tail meets the body, and a chain of thought dots — are derived from [comical-js](https://github.com/BloomBooks/comical-js) (`src/arcTail.ts`, `src/tail.ts`, `src/curveTail.ts`, `src/thoughtTail.ts`, `src/lineTail.ts`, `src/bubbleSpec.ts`). No library code is copied: the geometry is written from scratch for this project and mirrored in Python, paper.js is not used, and no new dependency is bundled.
```

на

```markdown
The tail geometry ideas — an axis spline through the bubble centre, a base on the body contour with its own width, a taper towards the tip, a fillet where the tail meets the body, and a chain of thought dots — are derived from [comical-js](https://github.com/BloomBooks/comical-js) (`src/arcTail.ts`, `src/tail.ts`, `src/curveTail.ts`, `src/thoughtTail.ts`, `src/lineTail.ts`, `src/bubbleSpec.ts`, `src/bubble.ts`). The editing ideas — a mid-handle with an automatic curve from `src/curveTail.ts` and `Bubble.defaultMid` in `src/bubble.ts`, and the refusal to drag a handle inside the bubble from `src/tail.ts` — come from the same project. No library code is copied: the geometry is written from scratch for this project and mirrored in Python, paper.js is not used, and no new dependency is bundled.
```

- [ ] **Step 4: Гейт**

```powershell
$env:NODE_PATH = Join-Path $env:TEMP "sbe-browser\node_modules"
$env:PYTHON = Join-Path $env:TEMP "sbe-venv\Scripts\python.exe"
& $env:PYTHON tools/validate_repo.py --browser
```

Ожидается зелёный вывод без `SKIP`.

- [ ] **Step 5: Скриншоты и время кадра**

Записать во временный каталог скрипт `%TEMP%\sbe-tail-visual-check.cjs`:

```js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { chromium } = require("playwright");
const ROOT = process.argv[2];
const OUT = process.argv[3];
const PROJECT_ID = "project:44444444-4444-4444-8444-444444444444";

(async () => {
  const server = spawn(process.env.PYTHON || "python", ["-u", "tests/serve_browser_test.py"], { cwd: ROOT });
  server.stderr.on("data", () => {});
  let browser;
  try {
    const port = await new Promise((resolve, reject) => {
      let text = "";
      const timer = setTimeout(() => reject(new Error("API test server timeout")), 30000);
      server.stdout.on("data", chunk => {
        text += chunk;
        const found = /SBE_TEST_SERVER=(\d+)/.exec(text);
        if (found) { clearTimeout(timer); resolve(Number(found[1])); }
      });
      server.on("exit", code => { clearTimeout(timer); reject(new Error(`API test server exited ${code}`)); });
    });
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/speech-bubble-forge/static/project-editor.html?host=forge-project&projectId=${PROJECT_ID}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof renderCanvas === "function" && typeof defaultBubble === "function" && typeof BubbleTailCore === "object" && BubbleTailCore !== null);
    const timing = await page.evaluate(() => {
      state.elements.length = 0;
      state.width = 1024;
      state.height = 1024;
      const items = [];
      for (let index = 0; index < 10; index += 1) {
        const item = defaultBubble("base-oval");
        item.x = 30 + (index % 5) * 195;
        item.y = 40 + Math.floor(index / 5) * 330;
        item.comic_scope = "free";
        item.general_comic_scope = "page";
        item.merge_overlap = false;
        items.push(item);
        state.elements.push(item);
      }
      setSelection([items[0].id], items[0].id);
      state.backgroundVisible = false;
      const median = samples => { const sorted = [...samples].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
      const measure = (fn, runs = 15) => {
        const samples = [];
        for (let index = 0; index < runs; index += 1) {
          const start = performance.now();
          fn();
          samples.push(performance.now() - start);
        }
        return Math.round(median(samples) * 10) / 10;
      };
      renderCanvas();
      const staticFrame = measure(() => renderCanvas());
      const dragFrame = measure(() => {
        items.forEach(item => { item.w = Math.max(120, item.w - 1); refreshAutoTails(item); });
        renderCanvas();
      });
      items.forEach(item => { item.w = 380; refreshAutoTails(item); });
      renderCanvas();
      return { staticFrame, dragFrame, autoTails: items.filter(item => item.tails[0] && item.tails[0].auto_curve === true).length };
    });
    await page.screenshot({ path: path.join(OUT, "tail-editing-canvas.png") });
    const thumbnail = await page.evaluate(() => {
      const canvasElement = document.createElement("canvas");
      drawPresetThumbnail(canvasElement, PRESET_BY_ID.get("base-oval"));
      return canvasElement.toDataURL("image/png");
    });
    fs.writeFileSync(path.join(OUT, "tail-editing-thumbnail.png"), Buffer.from(thumbnail.split(",")[1], "base64"));
    console.log(JSON.stringify({ timing, errors }, null, 2));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
```

Запустить:

```powershell
$env:NODE_PATH = Join-Path $env:TEMP "sbe-browser\node_modules"
$env:PYTHON = Join-Path $env:TEMP "sbe-venv\Scripts\python.exe"
node (Join-Path $env:TEMP "sbe-tail-visual-check.cjs") "D:\Speech-Bubble-Comic-Editor-for-Forge-Neo" $env:TEMP
```

Ожидается вывод с `errors: []` и `autoTails: 10`. Открыть оба PNG (инструмент чтения файлов показывает изображения) и убедиться:

- на выбранном бабле видны жёлтая ручка кончика, синяя ось и синяя ручка изгиба, хвост изогнут;
- миниатюра пресета показывает изогнутый хвост в ту же сторону; форма хвоста может отличаться от бабла не более чем на 4,4 % ширины тела (изгиб миниатюры считается на коробке 1×1 — принято решением человека);
- `staticFrame` не больше 76 мс; `dragFrame` — это сценарий группового ресайза всех десяти баблов, для него превышение 76 мс допустимо (осознанное исключение, см. Global Constraints).

Если `staticFrame` выше 76 мс, сначала проверить, что кэш геометрии на кадр работает (один вызов `buildTail` на хвост за кадр), и только потом искать лишние вызовы `autoBendFor`. Превышение в `dragFrame` ожидаемо: сценарий пересчитывает авто-изгиб всех десяти баблов за кадр.

- [ ] **Step 6: Коммит**

```powershell
git add -- tests/test_bubble_tail_renderer.py THIRD-PARTY-NOTICES.md
git diff --cached --name-status
git commit -m "Cover the auto curve flag in the exporter and notices" -- tests/test_bubble_tail_renderer.py THIRD-PARTY-NOTICES.md
```

