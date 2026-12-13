import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindStoryPlayer } from '../../app/rewind/story-player.mjs';

function player(t, zone) {
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  const doc = new EventTarget();
  const surface = new EventTarget();
  const control = { closest: () => control };
  let hit = surface;
  const selection = { isCollapsed: true };
  Object.assign(surface, {
    ownerDocument: doc,
    contains: target => target === surface || target === control,
    getBoundingClientRect: () => ({ left: 20, right: 320, top: 0, bottom: 600, width: 300 }),
  });
  doc.elementFromPoint = () => hit;
  doc.getSelection = () => selection;
  const turns = [];
  const detach = bindStoryPlayer(surface, { previous: () => turns.push('back'), next: () => turns.push('next'), zone });
  t.after(detach);

  function pointer(type, x, y = 100, id = 1, target = surface) {
    const event = Object.assign(new Event(type), { clientX: x, clientY: y, pointerId: id, isPrimary: id === 1, button: 0 });
    if (type === 'pointerdown') {
      doc.dispatchEvent(event);
      Object.defineProperty(event, 'target', { value: target });
      surface.dispatchEvent(event);
    } else {
      doc.dispatchEvent(event);
    }
  }
  function tap(x) {
    pointer('pointerdown', x);
    pointer('pointerup', x);
    surface.dispatchEvent(new Event('click'));
  }
  return { turns, pointer, tap, control, selection, advance: ms => { time += ms; }, releaseOver: element => { hit = element; }, detach };
}

test('the original transition guard and one-third tap zones work with synthetic clicks and cleanup', t => {
  const p = player(t);
  p.tap(220);
  p.advance(399);
  p.pointer('pointerdown', 220);
  p.advance(1);
  p.pointer('pointerup', 220);
  assert.deepEqual(p.turns, []);
  p.tap(119);
  p.tap(120);
  assert.deepEqual(p.turns, ['back', 'next']);
  p.detach();
  p.tap(180);
  assert.deepEqual(p.turns, ['back', 'next']);
});

test('only deliberate horizontal swipes change the chapter', t => {
  const p = player(t);
  p.advance(500);
  p.pointer('pointerdown', 260);
  p.pointer('pointerup', 180);
  p.pointer('pointerdown', 100);
  p.pointer('pointerup', 160, 110);
  p.pointer('pointerdown', 180);
  p.pointer('pointermove', 182, 150);
  p.pointer('pointerup', 250, 105);
  p.pointer('pointerdown', 220);
  p.pointer('pointerup', 240);
  p.pointer('pointerdown', 180);
  p.pointer('pointerdown', 175, 160, 2);
  p.pointer('pointerup', 260);
  p.pointer('pointerdown', 180);
  p.pointer('pointercancel', 180);
  p.pointer('pointerup', 180);
  p.pointer('pointerdown', 180);
  p.advance(600);
  p.pointer('pointerup', 180);
  assert.deepEqual(p.turns, ['next', 'back']);
});

test('interacting with a control or selecting text does not change the chapter', t => {
  const p = player(t);
  p.advance(500);
  p.pointer('pointerdown', 180, 100, 1, p.control);
  p.pointer('pointerup', 180);
  p.selection.isCollapsed = false;
  p.tap(180);
  p.selection.isCollapsed = true;
  p.pointer('pointerdown', 180);
  p.selection.isCollapsed = false;
  p.pointer('pointerup', 180);
  p.selection.isCollapsed = true;
  p.releaseOver(p.control);
  p.tap(180);
  assert.deepEqual(p.turns, []);
});

test('a narrow card centred in a wide surface takes its thirds from the card', t => {
  // A phone-shaped story centred on a landscape tablet: the surface is 300 wide, the card 120 to 240.
  const p = player(t, () => ({ getBoundingClientRect: () => ({ left: 120, right: 240, width: 120 }) }));
  p.advance(400);
  p.tap(125); // left edge of the card, past the surface's first third
  p.tap(159);
  p.tap(161);
  p.tap(60); // margin left of the card
  p.tap(300); // margin right of the card
  assert.deepEqual(p.turns, ['back', 'back', 'next', 'back', 'next']);
  const q = player(t, () => null);
  q.advance(400);
  q.tap(119);
  q.tap(120);
  assert.deepEqual(q.turns, ['back', 'next']);
});
