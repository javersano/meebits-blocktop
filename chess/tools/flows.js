// Runs inside the page (node tools/shoot.mjs --query "play=two" --run-file tools/flows.js): plays the
// special moves through the real stage with the clock held, and reports anything that ends up wrong.
const C = window.__chess, fails = [];
const ok = (cond, what) => { if (!cond) fails.push(what); };
const go = async (from, to, promo) => { const m = C.move(from, to, promo); C.step(9); const r = await m; C.step(1); return r; };
const both = (id, sq, what) => ok(C.where(id) === sq && C.seen(id) === sq, `${what}: ${id} should be ${sq}, the game says ${C.where(id)}, the stage shows ${C.seen(id)}`);
C.hold = true;

C.newGame('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
await go('e1', 'g1'); both('wke', 'g1', 'castling short'); both('wrh', 'f1', 'castling short');
await go('e8', 'c8'); both('bke', 'c8', 'castling long'); both('bra', 'd8', 'castling long');

C.newGame('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
await go('e5', 'd6'); both('wpa', 'd6', 'en passant'); both('bpa', 'bench', 'en passant');

C.newGame('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
await go('a7', 'a8', 'q'); both('wq+0', 'a8', 'promotion'); both('wpa', 'gone', 'promotion');
ok(C.state().fen.startsWith('Q3k3'), `promotion: the position is ${C.state().fen}`);
C.undo(); C.step(0.5); both('wpa', 'a7', 'promotion undone'); both('wq+0', 'gone', 'promotion undone');

C.newGame();
for (const [a, b] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) await go(a, b);
ok(C.state().over === 'checkmate', `fool's mate: over is ${C.state().over}`);
C.undo(); C.step(0.5);
ok(C.state().over === null && C.state().moves === 3, `undo after mate: over ${C.state().over}, moves ${C.state().moves}`);
both('bqd', 'd8', 'undo after mate');

// a finger: a piece's own body picks it up, a mark on the floor moves it, an enemy's body takes it
const settle = async () => { C.step(9); await new Promise((r) => setTimeout(r, 30)); C.step(1); };
C.newGame();
C.touch('e2', 1.3); ok(C.state().selected === 'e2' && C.state().targets.join() === 'e3,e4', `touching the e2 pawn: selected ${C.state().selected}, targets ${C.state().targets}`);
C.touch('e2', 1.3); ok(C.state().selected === null, 'touching it again puts it down');
C.touch('e2', 1.3); C.touch('e4'); await settle();
both('wpe', 'e4', 'touch to move');
C.touch('d7', 1.3); ok(C.state().selected === 'd7', `touching the d7 pawn: selected ${C.state().selected}`);
C.touch('d5'); await settle();
C.touch('e4', 1.2); C.touch('d5', 1.2); await settle();
both('wpe', 'd5', 'touching an enemy to take it'); both('bpd', 'bench', 'touching an enemy to take it');
C.touch('a1', 1.5); ok(C.state().selected === null, 'it is Black\'s turn: a white piece cannot be picked up');
// the square just behind a piece is under its head as the camera sees it: the mark there still works
C.newGame();
C.touch('g1', 1.5); ok(C.state().selected === 'g1', `touching the g1 knight: selected ${C.state().selected}`);
C.touch('f3'); await settle();
both('wng', 'f3', 'a mark behind a piece');
C.touch('e7', 1.3); C.touch('e6'); await settle();
both('bpe', 'e6', 'a mark right behind the piece itself');

// the computer answers
C.hold = false;
C.newGame();
return { fails };
