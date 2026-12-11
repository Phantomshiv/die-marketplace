// Illustrative catalog only. Never imported or uploaded to Shopify.
const definitions = [
  ['game-boy-color-jaune', 'Game Boy Color — Jaune', 'Nintendo', 'Game Boy Color', 1998, 8990, 'NEAR_MINT', 'hero-gameboy.jpg', 'Très légères marques au dos de la coque. Écran propre.', true],
  ['playstation-originale', 'PlayStation — Édition originale', 'Sony', 'PlayStation', 1994, 7490, 'GOOD', 'playstation.webp', 'Traces d’usage sur la coque. Une manette et câbles inclus.', true],
  ['game-boy-classic', 'Game Boy Classic — Gris', 'Nintendo', 'Game Boy', 1989, 6990, 'GOOD', 'gameboy.webp', 'Coque légèrement jaunie. Micro-rayures sur la vitre.', true],
  ['dreamcast-pal', 'Dreamcast — PAL', 'Sega', 'Dreamcast', 1999, 11990, 'NEAR_MINT', 'dreamcast.webp', 'Légères marques sous la console. Boîte absente.', true],
  ['game-boy-color-collection', 'Game Boy Color — Collection', 'Nintendo', 'Game Boy Color', 1998, 10990, 'MINT', 'hero-gameboy.jpg', 'État de collection. Carton présentant une petite marque.', true],
  ['playstation-pour-pieces', 'PlayStation — Pour pièces', 'Sony', 'PlayStation', 1994, 2490, 'HS', 'playstation.webp', 'Lecteur de disques hors service. Vendue sans manette.', true],
  ['game-boy-a-restaurer', 'Game Boy — À restaurer', 'Nintendo', 'Game Boy', 1989, 3990, 'FAIR', 'gameboy.webp', 'Coque jaunie. Son faible. À restaurer.', true],
  ['dreamcast-vendue', 'Dreamcast — Le dernier niveau', 'Sega', 'Dreamcast', 1999, 9990, 'GOOD', 'dreamcast.webp', 'Traces d’usage sur la coque.', false],
];
const field = (value) => ({ value });
export const products = definitions.map(([handle, title, vendor, platform, year, price, grade, image, defect, available], i) => {
  const photo = { src: `/assets/${image}`, alt: `${title}, vue d’illustration — ce n’est pas une photo d’un objet en vente`, width: 1000, height: 1000 };
  const market = { currency: 'EUR', low: Math.round(price / 100 * .85), high: Math.round(price / 100 * 1.15), sample_size: 12 + i, estimated_at: '2026-12-10', references: [] };
  return {
    id: i + 1, handle, title, vendor, published_at: new Date(Date.UTC(2026,11,10,12-i)).toISOString(), type: 'Consoles', object_type: 'product', url: `/products/${handle}`, price, available, description: `<p>Un morceau d’histoire du jeu vidéo, prêt pour une nouvelle collection.</p><p>Modèle ${platform} de ${year}. Consultez la fiche d’expertise pour l’état et les éléments inclus.</p><p><strong>Démonstration :</strong> produit, état, prix et comparables fictifs. Les photos sont des illustrations du modèle, pas celles d’un exemplaire à vendre.</p>`,
    featured_image: photo, images: [photo, { ...photo, alt: `${title}, illustration agrandie` }],
    selected_or_first_available_variant: { id: 1001 + i, sku: `DIE-CON-2612-${String(i + 1).padStart(4, '0')}`, inventory_quantity: available ? 1 : 0 },
    metafields: {
      retro: { plateforme: field(platform), ...(grade === 'HS' ? { etat_grade: field('HS') } : {}), etat_justification: field(defect) },
      custom: { condition: field(grade), year: field(year), defects: field([defect]), has_box: field(i === 4), has_manual: field(i === 4), market_comps: field(market) },
    },
  };
});
export const conditionLabels = { MINT: 'Comme neuf', NEAR_MINT: 'Très bon état', GOOD: 'Bon état', FAIR: 'État d’usage', HS: 'Pour pièces' };
export const pages = {
  'notre-histoire': { title: 'Les objets ont encore des histoires à vivre.', content: '<p>Une console qu’on reconnaît au premier coup d’œil. Un bruit de démarrage qu’on n’a jamais oublié. Le plaisir de retomber sur un objet qu’on croyait perdu.</p><h2>Moins de neuf. Plus d’histoires.</h2><p>DIE. fait de la place aux objets rétro et aux passions qui durent. Chaque pièce a sa propre fiche, ses photos et son état détaillé. Ici, les défauts ne sont pas cachés : ils font partie de l’histoire.</p><h2>La technologie au service de la transparence</h2><p>L’IA peut aider à identifier une pièce et à estimer sa valeur. Une estimation reste une estimation, pas une garantie. Les photos et les défauts décrits sont vos premiers repères.</p><p><strong>Vous explorez une démonstration.</strong> Le catalogue est fictif et aucune vente n’est possible ici.</p>' },
  faq: { title: 'Les questions qu’on se pose.', content: '<h2>Est-ce la photo de l’objet que je recevrai ?</h2><p>En boutique, les photos doivent montrer la pièce exacte. Dans cette démonstration, les photos illustrent uniquement le modèle et aucun objet n’est vendu.</p><h2>Comment est estimé le prix ?</h2><p>La fiche affiche une fourchette, un nombre de comparables et une date quand ces informations sont disponibles. Les annonces actives ne sont pas des ventes conclues.</p><h2>Une pièce au panier est-elle réservée ?</h2><p>Non. La disponibilité sera confirmée au paiement. Chaque pièce est unique.</p><h2>Livraison et retours ?</h2><p>Les zones, tarifs et modalités doivent être configurés et validés par le vendeur avant l’ouverture. Le paiement présente les frais avant confirmation.</p>' },
  contact: { title: 'On se parle ?', content: '<p>Une question sur une pièce ? Indiquez son nom ou sa référence.</p><p><strong>Mode démonstration :</strong> aucun message n’est envoyé. Ne saisissez pas de données personnelles réelles.</p>' },
};
