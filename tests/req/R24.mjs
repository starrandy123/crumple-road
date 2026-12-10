// R24: the recovery clause of R23's part (b), planted separately: remove the clause and the car stays lost off the road and on its side.
import r23 from './R23.mjs';
export default { id: 'R24', owner: 'P4', plant: { file: 'game/src/game/game.js', find: 'if (S.offT >= G.offRoadSeconds || S.sideT >= G.sideSeconds) {', replace: 'if (false) {   /* PLANT: no recovery clause */' }, run: r23.run };
