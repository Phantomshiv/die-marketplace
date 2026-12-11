// Illustrative catalog only. Never imported or uploaded to Shopify.
const definitions = [
  ['snake-eyes-v2-1985', 'Snake Eyes v2 — 1985', 'G.I. Joe', 1985, 8990, 'NEAR_MINT', 'night', 'Très légère usure de la peinture sur la visière.', true, 'Mathieu', 92],
  ['cobra-commander-1983', 'Cobra Commander — 1983', 'Cobra', 1983, 7490, 'GOOD', 'cobra', 'Emblème Cobra légèrement effacé. Pistolet présent.', true, 'Mathieu', 78],
  ['duke-tiger-force-1988', 'Duke Tiger Force — 1988', 'Tiger Force', 1988, 6990, 'GOOD', 'tiger', 'Articulations un peu souples. Casque présent.', true, 'Mathieu', 70],
  ['storm-shadow-1984', 'Storm Shadow — 1984', 'Cobra', 1984, 11990, 'NEAR_MINT', 'python', 'Blanc légèrement jauni. Arc et sabres présents.', true, 'Léa', 88],
  ['flint-1985', 'Flint — 1985', 'G.I. Joe', 1985, 10990, 'MINT', 'joe', 'État de collection. Fiche découpée présente.', true, 'Léa', 61],
  ['python-viper-1989', 'Python Viper — 1989', 'Python Patrol', 1989, 2490, 'HS', 'python', 'Pouce cassé, joint torique à remplacer. Vendue sans accessoires.', true, '', 45],
  ['falcon-night-force-1988', 'Falcon Night Force — 1988', 'Night Force', 1988, 3990, 'FAIR', 'night', 'Peinture usée sur le béret. Entrejambe fragile.', true, 'Mathieu', 95],
  ['zartan-1984', 'Zartan — 1984', 'Dreadnoks', 1984, 9990, 'GOOD', 'cobra', 'Traces d’usage sur le torse.', false, 'Léa', 82],
];
const field = (value) => ({ value });
export const slug = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const products = definitions.map(([handle, title, faction, year, price, grade, image, defect, available, owner, rarity], i) => {
  const photo = { src: `/assets/figurine-${image}.svg`, alt: `${title}, illustration — ce n’est pas une photo d’une figurine en vente`, width: 1000, height: 1000 };
  const market = { currency: 'EUR', low: Math.round(price / 100 * .85), high: Math.round(price / 100 * 1.15), sample_size: 12 + i, estimated_at: '2026-12-10', references: [] };
  const complete = i % 2 === 0;
  return {
    id: i + 1, handle, title, vendor: 'Hasbro', published_at: new Date(Date.UTC(2026,11,10,12-i)).toISOString(), type: 'Figurine G.I. Joe', object_type: 'product', url: `/products/${handle}`, price, available, owner,
    tags: [faction, grade, 'Hasbro', `Années ${Math.floor(year / 10) * 10}`, ...(complete ? ['Complet'] : []), ...(owner ? [`Collectionneur: ${owner}`] : [])],
    // Comme sur la boutique : la collection d’un propriétaire ne contient que ses pièces en stock.
    collections: [...(owner && available ? [{ title: `Collection de ${owner}`, url: `/collections/collection-de-${slug(owner)}`, template_suffix: 'collectionneur' }] : []), { title: faction, url: `/collections/${slug(faction)}`, template_suffix: '' }],
    description: `<p>Une figurine articulée de la grande époque, prête pour une nouvelle collection.</p><p>${faction}, ${year}. Consultez la fiche d’expertise pour l’état et les accessoires inclus.</p><p><strong>Démonstration :</strong> figurine, état, prix et comparables fictifs. Les images sont des illustrations, pas celles d’un exemplaire à vendre.</p>`,
    featured_image: photo, images: [photo, { ...photo, alt: `${title}, illustration agrandie` }],
    selected_or_first_available_variant: { id: 1001 + i, sku: `DIE-JOE-2612-${String(i + 1).padStart(4, '0')}`, inventory_quantity: available ? 1 : 0 },
    metafields: {
      retro: { ...(grade === 'HS' ? { etat_grade: field('HS') } : {}), etat_justification: field(defect) },
      custom: { condition: field(grade), faction: field(faction), ...(owner ? { owner: field(owner) } : {}), rarity_score: field(rarity), year: field(year), defects: field([defect]), has_box: field(i === 4), has_manual: field(i === 4), market_comps: field(market) },
    },
  };
});
export const conditionLabels = { MINT: 'Comme neuf', NEAR_MINT: 'Très bon état', GOOD: 'Bon état', FAIR: 'État d’usage', HS: 'Pour pièces' };
export const pages = {
  'notre-histoire': { title: 'Les figurines ont encore des missions à mener.', content: '<p>Un commando qu’on reconnaît au premier coup d’œil. Un cri de ralliement qu’on n’a jamais oublié. Le plaisir de retomber sur la figurine qu’on croyait perdue.</p><h2>Moins de neuf. Plus d’histoires.</h2><p>DIE. est une boutique consacrée uniquement aux figurines G.I. Joe et aux collections de ceux qui les aiment. Chaque pièce a sa propre fiche, ses photos et son état détaillé. Ici, les défauts ne sont pas cachés : ils font partie de l’histoire.</p><h2>La technologie au service de la transparence</h2><p>L’IA peut aider à identifier une pièce et à estimer sa valeur. Une estimation reste une estimation, pas une garantie. Les photos et les défauts décrits sont vos premiers repères.</p><p><strong>Vous explorez une démonstration.</strong> Le catalogue est fictif et aucune vente n’est possible ici.</p>' },
  faq: { title: 'Les questions qu’on se pose.', content: '<h2>Est-ce la photo de la figurine que je recevrai ?</h2><p>En boutique, les photos doivent montrer la pièce exacte. Dans cette démonstration, les photos illustrent uniquement le modèle et aucune figurine n’est vendue.</p><h2>Comment est estimé le prix ?</h2><p>La fiche affiche une fourchette, un nombre de comparables et une date quand ces informations sont disponibles. Les annonces actives ne sont pas des ventes conclues.</p><h2>Une pièce au panier est-elle réservée ?</h2><p>Non. La disponibilité sera confirmée au paiement. Chaque pièce est unique.</p><h2>Livraison et retours ?</h2><p>Les zones, tarifs et modalités doivent être configurés et validés par le vendeur avant l’ouverture. Le paiement présente les frais avant confirmation.</p>' },
  contact: { title: 'On se parle ?', content: '<p>Une question sur une pièce ? Indiquez son nom ou sa référence.</p><p><strong>Mode démonstration :</strong> aucun message n’est envoyé. Ne saisissez pas de données personnelles réelles.</p>' },
};
