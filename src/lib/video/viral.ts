/**
 * Sous-titres « viraux » : ce qui rend un mot important, et comment le montrer.
 *
 * - **Couleur selon le sens** : rouge pour la colère, la négativité ou la haine ; vert pour
 *   l'appréciation, les émotions positives ou les encouragements ; jaune pour ce qui doit frapper
 *   (chiffres, argent, « jamais », « attention », « secret »…). Le reste en blanc.
 * - **Émoji contextuel** au-dessus des mots forts (💰 sur « argent », 😂 sur « mdr »…).
 * - **Couleur presque partout** (façon « recap ») : jusqu'à deux mots colorés par page (la moitié
 *   sur deux lignes) ; une page sans mot marqué colore son mot-clé (le plus long hors mots-outils)
 *   d'une couleur d'accent qui tourne : jaune, vert, rouge (sans sens, juste pour varier).
 * - **Sobriété des émojis** : un émoji au plus par page de sous-titres, et un toutes les ~2 s au
 *   plus (jamais deux fois le même d'affilée). Mieux vaut peu, mais juste.
 *
 * Le sens est lu dans un lexique français et anglais, avec le contexte immédiat : la négation
 * (« pas génial » devient négatif, « pas mauvais » neutre, « pas mal » positif), « nulle part »,
 * etc. Tout est calculé dans le navigateur, sans IA ni réseau : instantané et gratuit.
 * Fonctions pures, testées dans tests/viral.test.ts.
 */
import type { SubtitleCue, Subtitles } from "../edit-plan";
import { captionPages, type CaptionPage, type DisplayWord } from "./overlays";

/** Ton d'un mot : négatif (rouge), positif (vert) ou fort (jaune). */
export type Tone = "negative" | "positive" | "strong";

export interface WordMark {
  tone: Tone | null;
  emoji: string | null;
}

/**
 * Couleurs des mots marqués, relevées sur des sous-titres de vidéos « recap » : rouge et vert néon
 * tels quels, jaune ramené à la même luminosité (il était assombri par la compression).
 */
export const TONE_COLORS: Record<Tone, string> = {
  negative: "#fb1409",
  positive: "#0afe05",
  strong: "#fffb1e",
};

/** Écart minimal entre deux émojis (secondes) ; même émoji : écart plus grand. */
const EMOJI_GAP = 1.8;
const SAME_EMOJI_GAP = 5;

/**
 * Lexique : groupes de mots (forme sans accents, en minuscules) avec leur ton et leur émoji.
 * « mot* » = tout mot qui commence ainsi (« genial* » : génial, géniale, géniaux…).
 * Les mots trop ambigus sont laissés de côté exprès (« bien », « terrible », « monde »…).
 */
const GROUPS: { tone: Tone | null; emoji: string | null; words: string }[] = [
  // Négatif
  { tone: "negative", emoji: "😡", words: "haine haineu* hais hait haissent deteste* colere enerv* furieu* furax rage rageu* agace* insupportable* hate hated hates hating angry furious pissed annoying" },
  { tone: "negative", emoji: "👎", words: "nul nulle nuls nulles naze nazes horrible* affreu* degueu* degout* pire pires mauvais* minable* pourri* catastroph* desastre* awful worst bad worse disgusting gross trash garbage sucks" },
  { tone: "negative", emoji: "🚩", words: "arnaque* escroc* mensonge* menteu* mentir mentent faux fausse scam scams scammer* lie lies liar* lying fake fraud*" },
  { tone: "negative", emoji: "💀", words: "mort morte morts mortes mourir meurt meurent tue tuer dead death die died dies dying kill kills killed killing killer*" },
  { tone: "negative", emoji: "😱", words: "peur effray* terrifi* flippe flipper flippant* angoiss* panique* horreur scared afraid fear terrified horror panic*" },
  { tone: "negative", emoji: "😢", words: "triste* pleur* deprim* malheureu* decu decue decus decues sad crying cry cried heartbroken depress*" },
  { tone: "negative", emoji: "❌", words: "echec* echoue* perdu perdue perdus perdues perdre perd perdent erreur* fail fails failed failure lost lose loser* wrong mistake*" },
  { tone: "negative", emoji: null, words: "probleme* souci soucis galere* crise* stress stresse* stressant* problem* issue issues crisis stressed idiot* stupide* debile* con conne connard* abruti* imbecile* stupid dumb merde shit" },
  // Positif
  { tone: "positive", emoji: "❤️", words: "amour amoureu* adore* aime aiment aimer coeur love loved loves lovely" },
  { tone: "positive", emoji: "🔥", words: "genial* top excellent* epique* epic legendaire* legendary masterclass awesome brillant* brilliant phenomenal* exceptionnel*" },
  { tone: "positive", emoji: "🤩", words: "incroyable* extraordinaire* impressionn* hallucinant* amazing incredible unbelievable wow waouh" },
  { tone: "positive", emoji: "✨", words: "magnifique* parfait parfaite parfaits parfaites sublime* beau belle beaux belles splendide* merveill* beautiful perfect gorgeous stunning wonderful" },
  { tone: "positive", emoji: "😁", words: "heureux heureuse heureuses content contente contents contentes joie bonheur kiff* happy joy glad" },
  { tone: "positive", emoji: "😂", words: "rire rigol* marrant* drole drole* hilarant* mdr ptdr lol funny hilarious laugh*" },
  { tone: "positive", emoji: "🏆", words: "gagne* victoire* champion* reussi* reussir reussite* succes winner* win wins winning won victory success*" },
  { tone: "positive", emoji: "🙏", words: "merci thanks thank grateful reconnaissant*" },
  { tone: "positive", emoji: "👏", words: "bravo felicitation* congrats congratulations" },
  { tone: "positive", emoji: "🎁", words: "cadeau* gratuit* offert offerte free gift gifts" },
  { tone: "positive", emoji: null, words: "super cool sympa facile* meilleur meilleure meilleurs meilleures best great nice easy" },
  // Fort
  { tone: "strong", emoji: "💰", words: "argent fric thune thunes oseille euro euros dollar* million* milliard* riche riches richesse fortune* salaire* money cash rich billion* salary" },
  { tone: "strong", emoji: "🤯", words: "fou folle folles dingue* ouf choquant* choque choquee choques crazy insane wild shocking shocked" },
  { tone: "strong", emoji: "⚠️", words: "danger* attention alerte* urgent* urgence* piege* warning careful risk risks risky trap*" },
  { tone: "strong", emoji: "🤫", words: "secret secrete secrets secretes hidden" },
  { tone: "strong", emoji: "⚡", words: "vite rapide* rapidement instantane* fast quick quickly instantly" },
  { tone: "strong", emoji: "💡", words: "idee idees astuce* conseil* idea ideas tip tips hack hacks trick tricks" },
  { tone: "strong", emoji: "💪", words: "muscle* puissan* strong strength powerful" },
  { tone: "strong", emoji: "🛑", words: "stop arrete arretez arreter" },
  { tone: "strong", emoji: null, words: "jamais toujours absolument totalement never always absolutely totally" },
  // Neutre : émoji seul
  { tone: null, emoji: "🧠", words: "cerveau* intelligen* genie brain brains smart genius" },
  { tone: null, emoji: "🎯", words: "objectif* goal goals cible target*" },
  { tone: null, emoji: "🎮", words: "jeu jeux gaming gamer* game games" },
  { tone: null, emoji: "🎵", words: "musique* chanson* music song songs" },
  { tone: null, emoji: "📱", words: "telephone* smartphone* iphone* phone phones" },
  { tone: null, emoji: "🤖", words: "robot* chatgpt" },
  { tone: null, emoji: "🌍", words: "planete* planet world" },
  { tone: null, emoji: "🍔", words: "manger mange bouffe bouffer nourriture food eat eating faim hungry" },
  { tone: null, emoji: "😴", words: "dormir dort sommeil fatigue fatigues fatiguee sleep sleeping tired" },
];

interface Entry {
  tone: Tone | null;
  emoji: string | null;
}

const EXACT = new Map<string, Entry>();
const PREFIXES: [string, Entry][] = [];
for (const g of GROUPS) {
  for (const w of g.words.split(/\s+/).filter(Boolean)) {
    const entry = { tone: g.tone, emoji: g.emoji };
    if (w.endsWith("*")) PREFIXES.push([w.slice(0, -1), entry]);
    else if (!EXACT.has(w)) EXACT.set(w, entry);
  }
}
// Préfixes longs d'abord : « reussite* » passe avant « reussi* ».
PREFIXES.sort((a, b) => b[0].length - a[0].length);

/** Mots qui nient le mot suivant. */
const NEGATIONS = new Set([
  "pas", "jamais", "aucun", "aucune", "sans", "not", "never", "no", "dont", "doesnt", "didnt", "isnt", "wasnt", "arent", "cant", "wont", "without",
]);

/**
 * Forme de recherche d'un mot : minuscules, sans accents ni ponctuation, élision retirée
 * (« l’argent » → « argent », « j’adore » → « adore », « Génial ! » → « genial »).
 */
export function lexKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu)['’]/, "")
    .replace(/['’]s$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function lookup(key: string): Entry | null {
  if (!key) return null;
  const exact = EXACT.get(key);
  if (exact) return exact;
  for (const [stem, entry] of PREFIXES) if (key.startsWith(stem)) return entry;
  return null;
}

/** Nombre, pourcentage ou somme (« 100 », « 10 000 », « 50 % », « 3€ ») : un mot fort. */
const NUMBER = /\d/;
const MONEY = /[€$£]|^\d.*(?:k€|k\$)$/i;

/**
 * Marque de chaque mot d'une phrase (ton et émoji), selon le mot et ses voisins. Les mots marqués
 * ici sont des candidats : `planViral` n'en garde qu'un par page.
 */
export function markWords(words: readonly { text: string; pause?: boolean }[]): WordMark[] {
  const keys = words.map((w) => lexKey(w.text));
  return words.map((w, i) => {
    const key = keys[i];
    const prev = keys[i - 1] ?? "";
    const next = keys[i + 1] ?? "";
    const raw = w.text.trim();

    // Expressions figées.
    if ((key === "mal" && prev === "pas") || (key === "bad" && prev === "not")) return { tone: "positive", emoji: null }; // « pas mal »
    if ((key === "nul" || key === "nulle") && next === "part") return { tone: null, emoji: null }; // « nulle part »
    if (key === "faux" && prev === "en") return { tone: null, emoji: null };

    // Intelligence artificielle : « IA » / « AI » en capitales seulement (« j’ai » n’est pas « AI »).
    if (/^(?:IA|AI)\b/.test(raw)) return { tone: null, emoji: "🤖" };

    if (NUMBER.test(key)) {
      return { tone: "strong", emoji: MONEY.test(raw) || /^(?:euros?|dollars?)$/.test(next) ? "💰" : null };
    }

    const entry = lookup(key);
    if (!entry) return { tone: null, emoji: null };

    // Négation : « pas génial », « n’aime pas », « never good ».
    // « pas » qui suit ne compte que dans la même proposition (« génial, pas vrai ? » reste positif).
    const negated = NEGATIONS.has(prev) || (next === "pas" && !w.pause) || /^n['’]/i.test(raw);
    if (negated && entry.tone !== null) {
      // Positif nié → négatif (sans émoji : ❤️ sur « je n’aime pas » serait faux) ; négatif ou fort nié → neutre.
      return { tone: entry.tone === "positive" ? "negative" : null, emoji: null };
    }
    return { tone: entry.tone, emoji: negated ? null : entry.emoji };
  });
}

/** Marques retenues pour une page de sous-titres (une par mot ; la plupart vides). */
export type PageMarks = WordMark[];

const TONE_RANK: Record<Tone, number> = { negative: 3, positive: 3, strong: 2 };
const EMPTY: WordMark = { tone: null, emoji: null };
/** Mots colorés par page au plus : 2, ou la moitié des mots sur une page de deux lignes (jamais tout en couleur). */
const maxColored = (words: number) => Math.max(2, Math.ceil(words / 2));

/** Mots-outils, jamais mis en avant comme mot-clé (forme lexKey). */
const STOPWORDS = new Set(
  ("alors aussi autre avec avoir cela celle celui cette comme dans depuis donc elle elles encore entre etait etre fait faire " +
    "leur leurs mais meme nous notre parce pendant peut plus pour quand quel quelle quels quoi sans sont suis tous tout toute " +
    "toutes tres vers voila vous votre about also because been could from have here into just like much only really should " +
    "some than that their them then there they this very were what when where which while will with would your").split(" "),
);

/**
 * Mot-clé d'une page (index), ou -1 : le plus long des mots d'au moins 4 lettres qui ne sont pas
 * des mots-outils (« on a testé cette méthode » → « méthode »).
 */
export function keyWord(words: readonly { text: string }[]): number {
  let best = -1;
  let bestLen = 3;
  words.forEach((w, k) => {
    const key = lexKey(w.text);
    if (key.length > bestLen && !STOPWORDS.has(key)) {
      best = k;
      bestLen = key.length;
    }
  });
  return best;
}

/** Couleurs d'accent des mots-clés sans sens marqué, à tour de rôle (façon « recap »). */
const KEY_CYCLE: readonly Tone[] = ["strong", "positive", "negative"];

/**
 * Choix pour toute la piste : sur chaque page, des couleurs (le sens d'abord, puis les mots forts,
 * sinon le mot-clé en couleur d'accent) et un émoji au plus, en respectant l'écart minimal entre
 * deux émojis.
 */
export function planViral(cues: readonly SubtitleCue[]): Map<CaptionPage, PageMarks> {
  const plan = new Map<CaptionPage, PageMarks>();
  const last: { at: number; emoji: string | null } = { at: -Infinity, emoji: null };
  let accent = 0;
  let prevTone: Tone | null = null;
  for (const cue of cues) {
    const pages = captionPages(cue, "viral");
    const words = pages.flatMap((p) => p.words);
    const marks = markWords(words);
    let offset = 0;
    for (const page of pages) {
      const own = marks.slice(offset, offset + page.words.length);
      offset += page.words.length;
      const out: WordMark[] = page.words.map(() => EMPTY);

      // Couleurs : les mots au ton le plus marqué (à égalité, les plus longs), maxColored au plus.
      const toned = own
        .map((m, k) => k)
        .filter((k) => own[k].tone)
        .sort((a, b) => TONE_RANK[own[b].tone!] - TONE_RANK[own[a].tone!] || page.words[b].text.length - page.words[a].text.length)
        .slice(0, maxColored(page.words.length));
      for (const k of toned) out[k] = { tone: own[k].tone, emoji: null };
      // Page sans mot marqué (le cas le plus courant dans une prise de parole ordinaire) : son
      // mot-clé (et ses répétitions : « his phone, his phone! ») prend une couleur d'accent qui
      // tourne d'une page à l'autre, jamais celle de la page précédente. Sinon tout serait jaune.
      if (!toned.length) {
        const key = keyWord(page.words);
        if (key >= 0) {
          if (KEY_CYCLE[accent % KEY_CYCLE.length] === prevTone) accent++;
          const tone = KEY_CYCLE[accent++ % KEY_CYCLE.length];
          const lex = lexKey(page.words[key].text);
          page.words.forEach((w, k) => {
            if (lexKey(w.text) === lex) out[k] = { tone, emoji: null };
          });
        }
      }
      prevTone = out.find((m) => m.tone)?.tone ?? null;
      const colored = toned[0] ?? -1;

      // Émoji : de préférence sur le mot coloré, sinon le premier mot qui en a un.
      const candidates = own.map((m, k) => k).filter((k) => own[k].emoji);
      candidates.sort((a, b) => (a === colored ? -1 : b === colored ? 1 : a - b));
      for (const k of candidates) {
        const emoji = own[k].emoji!;
        const at = page.words[k].start;
        const gap = at - last.at;
        if (gap < EMOJI_GAP || (last.emoji === emoji && gap < SAME_EMOJI_GAP)) continue;
        out[k] = { ...out[k], emoji };
        last.at = at;
        last.emoji = emoji;
        break;
      }
      plan.set(page, out);
    }
  }
  return plan;
}

const planCache = new WeakMap<readonly SubtitleCue[], Map<CaptionPage, PageMarks>>();

/** Marques de la page affichée (calculées une fois pour toute la piste, puis gardées). */
export function viralPageMarks(subtitles: Pick<Subtitles, "cues">, page: CaptionPage): PageMarks {
  let plan = planCache.get(subtitles.cues);
  if (!plan) {
    plan = planViral(subtitles.cues);
    planCache.set(subtitles.cues, plan);
  }
  return plan.get(page) ?? page.words.map(() => EMPTY);
}

/** Pour les tests et l'aperçu : mots d'une page avec leur marque. */
export function describePage(words: readonly DisplayWord[], marks: PageMarks): string {
  return words
    .map((w, k) => {
      const m = marks[k];
      const tag = m.tone ? `[${m.tone}]` : "";
      return `${w.text}${tag}${m.emoji ? ` ${m.emoji}` : ""}`;
    })
    .join(" ");
}
