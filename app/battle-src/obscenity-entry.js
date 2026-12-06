// Bundled into public/vendor/obscenity.js (npm "obscenity", MIT). Used for the profile motto.
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';
const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
// also catch words spelled out letter by letter ("f u c k", "f.u.c.k")
const joinSpelled = s => s.replace(/(?:\b\w[\s._\-*]+){2,}\w\b/g, m => m.replace(/[\s._\-*]+/g, ''));
window.Obscenity = { bad: s => { s = String(s || ''); return matcher.hasMatch(s) || matcher.hasMatch(joinSpelled(s)); } };
