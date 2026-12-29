/* Écran Situer, rafale d'images d'une même visée (sans DOM, testée sous Node) : images gardées, vote entre images.

   Les images d'une rafale ne sont pas indépendantes : même reflet, même goutte, même flou. Trois lectures incertaines
   qui se ressemblent peuvent être trois fois la même erreur. La règle tient donc en trois points.
   1. Une lecture incertaine ne pèse rien : chaque image est jugée seule, avec la règle d'une photo seule
      (visee-calc.judge), et les votes de deux images ne s'additionnent jamais.
   2. L'image de référence est choisie avant toute lecture (la plus nette). Une valeur sûre sur elle le reste, comme sur
      une photo seule. Une valeur qu'elle laisse en doute ne devient sûre que si NEED autres images la lisent, chacune à
      elle seule, sûre et identique au dernier chiffre près. Sur une seule autre image, elle est montrée, à comparer.
   3. Un désaccord retire la certitude : une image sûre d'une autre valeur suffit contre une valeur sûre, la moindre
      lecture différente contre une valeur à rattraper. Le drone en vol stationnaire bouge un peu : un petit écart
      (DRIFT) n'est pas un désaccord, mais il ne confirme rien non plus.
   Une fausse certitude demande donc que deux images se trompent de la même façon, chacune sûre d'elle au point de
   tromper une photo seule, sans qu'aucune des autres ne lise autrement. */
import { READ } from './visee-calc.js';

export const TAKEN = 6, // images prises
  EVERY = 200, // ms entre deux images : assez pour que le tremblement et les reflets changent
  KEPT = 4, // images lues au plus, les plus nettes
  NEED = 2, // images sûres pour rattraper une valeur
  BUDGET = 9000; // ms : une image de plus ne se lit que si elle doit tenir dans ce temps (téléphone lent, photo difficile)

// Écart qu'une valeur peut prendre d'elle-même pendant une rafale (degrés pour lat et lon : 0,002 minute, 3 à 4 m)
const DRIFT = {
  lat: 0.002 / 60,
  lon: 0.002 / 60,
  alt: 2,
  rng: 2,
  cap: 2,
  dist: 2,
  asl: 0.5,
  tilt: 1,
  height: 0.5
};
/** Deux valeurs d'un champ peuvent-elles être vraies à une seconde d'écart ? */
export function near(field, a, b) {
  const d = Math.abs(a - b);
  return (field === 'cap' ? Math.min(d, 360 - d) : d) <= DRIFT[field] + 1e-9;
}

/**
 * Images gardées pendant la prise : les KEPT plus nettes, la plus nette d'abord. list : [{ sharp, ... }] déjà gardées ;
 * x : la nouvelle. Retour : { list, out : images à oublier }.
 */
export function keepSharp(list, x, n = KEPT) {
  const all = [...list, x].sort((a, b) => b.sharp - a.sharp);
  return { list: all.slice(0, n), out: all.slice(n) };
}

/**
 * Vote entre les images d'une rafale. images : valeurs jugées de chacune (visee-calc.judge), la référence d'abord ; une
 * image peut ne pas avoir lu tous les champs. Retour : comme judge, { champ : { v, text, vote, firm, reads, box, px } },
 * pris sur une seule image, avec en plus : at (numéro de cette image), sure (nombre d'images qui lisent cette valeur
 * exacte, sûres), clash (vrai : une autre image lit autre chose).
 */
export function join(images) {
  const out = {};
  for (const f of READ) {
    const L = images.map((im, at) => ({ at, ...im[f] })).filter((x) => x.reads),
      firm = L.filter((x) => x.firm),
      ref = L[0],
      // montrée : la valeur de la référence si elle y est sûre, sinon de la première image sûre, sinon la première lue
      best = firm[0] || L.find((x) => x.v !== null) || L.find((x) => x.box) || ref,
      sure = firm.filter((x) => x.v === best.v).length,
      other = (x) => x.v !== null && !near(f, x.v, best.v),
      // sûre sur la référence : seule une lecture sûre la contredit ; à rattraper : la moindre autre lecture suffit
      held = best.at === 0 && best.firm,
      clash = best.v !== null && (held ? firm : L).some(other);
    out[f] = { ...best, sure, clash, firm: best.firm && !clash && (held || sure >= NEED) };
  }
  return out;
}

/** Reste-t-il le temps de lire une image de plus ? spent : ms depuis le début, last : ce qu'a pris la dernière. */
export const inTime = (spent, last) => spent + last <= BUDGET;

/** Champs à lire encore sur l'image suivante : ceux qui ne sont pas sûrs et peuvent le devenir. values : voir join. */
export function unsettled(values) {
  return READ.filter((f) => !values[f].firm && !(values[f].clash && values[f].sure));
}
