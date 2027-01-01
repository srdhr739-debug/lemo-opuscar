import { createStage, makeFilm, boot } from './kit.js';
import { buildStory } from './story.js'; import { loadBoy } from './boy.js';
import B from './beats.json';
import vo from './vo.json'; // written by audio/vo.py: { at, duration, lines, captions }; empty when there is no voice-over

const [width, height] = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080] }[B.format || '9:16'];
(async () => { await loadBoy();
const stage = createStage({ video: { width, height, fps: B.fps, duration: B.duration }, exposure: 1.0 });
const story = buildStory(stage, { ...B, vo });
const film = makeFilm(stage, story);
boot(film, stage, story);

})();
