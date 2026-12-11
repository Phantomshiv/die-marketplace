/* Native Shopify Ajax APIs; no framework or third-party tracking. */
(() => {
  const root = document.body.dataset.root || '/';
  const url = (path) => `${root.endsWith('/') ? root : `${root}/`}${path}`;
  const money = (cents) => new Intl.NumberFormat(document.documentElement.lang || 'fr', { style: 'currency', currency: document.body.dataset.currency || 'EUR' }).format(cents / 100);
  const status = (text) => { document.getElementById('store-status').textContent = text; };
  const drawer = document.getElementById('cart-drawer');
  const request = async (path, options) => {
    const response = await fetch(url(path), { ...options, headers: { Accept: 'application/json', ...options?.headers } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.description || data.message || 'Impossible de mettre le panier à jour. Réessayez.');
    return data;
  };
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const safePath = (value) => {
    try { const parsed = new URL(value, location.href); return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : '#'; } catch { return '#'; }
  };
  function renderCart(cart) {
    document.querySelectorAll('[data-cart-count]').forEach((node) => { node.textContent = cart.item_count; });
    document.querySelectorAll('[data-cart-total]').forEach((node) => { node.textContent = money(cart.total_price); });
    document.querySelectorAll('[data-checkout]').forEach((node) => { node.disabled = !cart.item_count; });
    const content = document.getElementById('drawer-cart-content');
    content.replaceChildren();
    if (!cart.items.length) {
      const empty = element('div', 'empty-state cart-empty');
      empty.append(element('h3', '', 'Prêt pour la chasse aux trésors ?'), element('p', '', 'Votre inventaire attend sa première pépite.'));
      const link = element('a', 'button button-purple', 'Explorer la collection'); link.href = url('collections/all'); empty.append(link); content.append(empty);
    }
    cart.items.forEach((item) => {
      const line = element('article', 'cart-line');
      const imageLink = element('a'); imageLink.href = safePath(item.url);
      const image = element('img'); image.src = safePath(item.image || item.featured_image?.url); image.alt = item.product_title; image.width = 90; image.height = 100; imageLink.append(image);
      const copy = element('div'); const title = element('h3'); const link = element('a', '', item.product_title); link.href = safePath(item.url); title.append(link);
      const remove = element('button', 'cart-remove', 'Retirer'); remove.type = 'button'; remove.dataset.removeKey = item.key; remove.setAttribute('aria-label', `Retirer ${item.product_title}`);
      copy.append(title, element('p', '', `${item.properties?.['État'] || 'Pièce unique'} · Qté ${item.quantity}`), element('strong', '', money(item.final_line_price)), remove);
      line.append(imageLink, copy); content.append(line);
    });
  }
  async function openCart() {
    if (!drawer.open) drawer.showModal();
    const error = drawer.querySelector('.drawer-error'); error.hidden = true;
    try { renderCart(await request('cart.js')); } catch (e) { error.textContent = e.message; error.hidden = false; }
  }
  document.querySelectorAll('[data-open-cart]').forEach((button) => button.addEventListener('click', openCart));
  document.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }));
  document.querySelectorAll('.product-form').forEach((form) => form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[name="add"]'); const error = form.querySelector('.form-error'); error.hidden = true; button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const data = new FormData(form);
      const cart = await request('cart.js');
      if (!cart.items.some((item) => String(item.variant_id) === String(data.get('id')))) await request('cart/add.js', { method: 'POST', body: data });
      status('La pièce est dans votre inventaire.'); await openCart();
    } catch (e) { error.textContent = e.message; error.hidden = false; status(e.message); }
    finally { button.disabled = false; button.removeAttribute('aria-busy'); }
  }));
  document.addEventListener('click', async (event) => {
    const remove = event.target.closest('[data-remove-key]'); if (!remove) return;
    event.preventDefault(); remove.setAttribute('aria-busy', 'true');
    try {
      const cart = await request('cart/change.js', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: remove.dataset.removeKey, quantity: 0 }) });
      if (remove.closest('.cart-page')) { location.reload(); return; }
      renderCart(cart); status('Pièce retirée de votre inventaire.');
    } catch (e) { const error = drawer.querySelector('.drawer-error'); error.textContent = e.message; error.hidden = false; }
    finally { remove.removeAttribute('aria-busy'); }
  });
  const zoom = document.getElementById('image-zoom');
  document.querySelectorAll('[data-zoom-image]').forEach((button) => button.addEventListener('click', () => {
    const image = zoom.querySelector('img'); image.src = button.dataset.zoomImage; image.alt = document.getElementById('main-product-image').alt; zoom.showModal();
  }));
  document.querySelectorAll('[data-gallery-src]').forEach((button) => button.addEventListener('click', () => {
    const image = document.getElementById('main-product-image'); image.removeAttribute('srcset'); image.src = button.dataset.gallerySrc; image.alt = button.dataset.galleryAlt;
    document.querySelector('[data-zoom-image]').dataset.zoomImage = button.dataset.galleryZoom;
    document.querySelectorAll('[data-gallery-src]').forEach((thumb) => thumb.setAttribute('aria-pressed', String(thumb === button)));
  }));
  const menuButton = document.querySelector('.mobile-menu-toggle');
  menuButton?.addEventListener('click', () => { const menu = document.getElementById('mobile-menu'); menu.hidden = !menu.hidden; menuButton.setAttribute('aria-expanded', String(!menu.hidden)); });
  const filterForm = document.getElementById('collection-filters');
  const filterToggle = document.querySelector('.filter-toggle');
  const closeFilters = () => { filterForm?.classList.remove('is-open'); filterForm?.removeAttribute('role'); filterForm?.removeAttribute('aria-modal'); filterToggle?.setAttribute('aria-expanded', 'false'); filterToggle?.focus(); };
  filterToggle?.addEventListener('click', () => { filterForm.classList.add('is-open'); filterForm.setAttribute('role', 'dialog'); filterForm.setAttribute('aria-modal', 'true'); filterForm.setAttribute('aria-label', 'Filtrer la collection'); filterToggle.setAttribute('aria-expanded', 'true'); filterForm.querySelector('.filter-close').focus(); });
  document.querySelector('.filter-close')?.addEventListener('click', closeFilters);
  document.getElementById('sort-by')?.addEventListener('change', () => filterForm.requestSubmit());
  document.addEventListener('keydown', (event) => {
    if (!filterForm?.classList.contains('is-open')) return;
    if (event.key === 'Escape') closeFilters();
    if (event.key === 'Tab') {
      const nodes = [...filterForm.querySelectorAll('a[href],button,input,select')].filter((node) => !node.disabled && node.getClientRects().length);
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1).focus(); }
      if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
    }
  });
  document.querySelectorAll('[data-predictive]').forEach((form) => {
    const input = form.querySelector('input[type="search"]'); const panel = form.querySelector('.search-suggestions'); let timer; let controller;
    const close = () => { panel.hidden = true; input.setAttribute('aria-expanded', 'false'); };
    input.addEventListener('input', () => {
      clearTimeout(timer); controller?.abort();
      if (input.value.trim().length < 2) { close(); return; }
      timer = setTimeout(async () => {
        controller = new AbortController();
        try {
          const params = new URLSearchParams({ q: input.value, 'resources[type]': 'product', 'resources[limit]': '5', 'resources[options][fields]': 'title,vendor,variants.sku,product_type,tag' });
          const data = await request(`search/suggest.json?${params}`, { signal: controller.signal });
          panel.replaceChildren(); const products = data.resources?.results?.products || [];
          products.forEach((product) => {
            const link = element('a', 'suggestion'); link.href = safePath(product.url);
            const image = element('img'); image.src = safePath(product.image); image.alt = ''; image.width = 48; image.height = 48;
            const copy = element('span'); copy.append(element('strong', '', product.title), element('span', '', product.vendor));
            // Predictive Search API returns decimal price strings, unlike the cart API.
            link.append(image, copy, element('span', '', money(Number(product.price) * 100))); panel.append(link);
          });
          if (!products.length) panel.append(element('p', '', 'Aucune pièce trouvée. Essayez un autre terme.'));
          panel.hidden = false; input.setAttribute('aria-expanded', 'true');
        } catch (e) { if (e.name !== 'AbortError') close(); }
      }, 200);
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { close(); input.focus(); }
      if (event.key === 'ArrowDown' && !panel.hidden) { event.preventDefault(); const links = [...panel.querySelectorAll('a')]; const next = links.indexOf(document.activeElement) + 1; links[next % links.length]?.focus(); }
      if (event.key === 'ArrowUp' && !panel.hidden) { event.preventDefault(); const links = [...panel.querySelectorAll('a')]; const previous = links.indexOf(document.activeElement) - 1; if (previous < 0) input.focus(); else links[previous]?.focus(); }
    });
    document.addEventListener('click', (event) => { if (!form.contains(event.target)) close(); });
    form.addEventListener('focusout', () => { setTimeout(() => { if (!form.contains(document.activeElement)) close(); }, 0); });
  });
})();

// Bandeau de collection : les pièces maîtresses s'affrontent en pixel art, dessinées à partir de leurs photos.
document.querySelectorAll('[data-battle]').forEach((battle) => {
  const canvas = battle.querySelector('canvas');
  const sources = [...battle.querySelectorAll('[data-fighter]')].map((link) => link.dataset.fighter);
  if (!canvas || sources.length === 0) { battle.hidden = true; return; }
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const W = canvas.width, H = canvas.height, GROUND = H - 8, HEAD = 18;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stars = Array.from({ length: 26 }, (_, i) => [(i * 37) % W, (i * 23) % (GROUND - 22), i % 3]);
  // Les pièces alternent entre les deux camps, la plus chère à gauche.
  const fighters = sources.map((src, i) => {
    const img = new Image();
    img.src = src;
    const side = i % 2 === 0 ? 1 : -1, row = Math.floor(i / 2);
    const home = side === 1 ? 14 + row * 26 : W - 14 - HEAD - row * 26;
    return { img, side, home, x: home, hit: 0, color: side === 1 ? '#f2c230' : '#d8402f' };
  });
  const CYCLE = 260;
  let shots = [], sparks = [];
  const draw = (t) => {
    const phase = t % CYCLE;
    ctx.fillStyle = '#141a26'; ctx.fillRect(0, 0, W, H);
    stars.forEach(([x, y, k]) => { if ((t >> 4) % 3 !== k) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); } });
    ctx.fillStyle = '#2f4a34'; ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = '#1c2a1f'; for (let x = (-(t >> 2) % 8); x < W; x += 8) ctx.fillRect(x, GROUND + 3, 4, 1);
    fighters.forEach((f, i) => {
      const reach = fighters.length > 1 ? 44 : 0;
      // Avance, tir, repli.
      const advance = phase < 80 ? phase / 80 : phase < 180 ? 1 : Math.max(0, 1 - (phase - 180) / 60);
      f.x = f.home + f.side * reach * advance;
      const walking = advance > 0 && advance < 1, step = walking && (t >> 3) % 2;
      if (fighters.length > 1 && phase >= 80 && phase < 180 && (phase + i * 11) % 34 === 0) shots.push({ x: f.x + (f.side === 1 ? HEAD : -2), y: GROUND - 14 - (i % 2) * 3, side: f.side, color: f.color });
      const x = Math.round(f.x + (f.hit > 0 ? -f.side * 2 : 0)), bob = walking ? (t >> 3) % 2 : (t >> 5) % 2;
      const top = GROUND - 8 - HEAD - bob;
      ctx.fillStyle = f.color; ctx.fillRect(x - 1, top - 1, HEAD + 2, HEAD + 2);
      if (f.img.complete && f.img.naturalWidth) ctx.drawImage(f.img, x, top, HEAD, HEAD);
      if (f.hit > 0 && f.hit % 2) { ctx.fillStyle = '#ffffffaa'; ctx.fillRect(x, top, HEAD, HEAD); }
      ctx.fillStyle = f.color; ctx.fillRect(x + 5, top + HEAD + 1, 8, 4);
      ctx.fillStyle = '#f7f5ee'; ctx.fillRect(x + (f.side === 1 ? 13 : 1), top + HEAD + 2, 4, 2);
      ctx.fillStyle = '#0b0e14'; ctx.fillRect(x + 5 + (step ? 1 : 0), top + HEAD + 5, 3, 3 + bob); ctx.fillRect(x + 10 - (step ? 1 : 0), top + HEAD + 5, 3, 3 + bob);
      if (f.hit > 0) f.hit--;
    });
    shots = shots.filter((s) => {
      s.x += s.side * 3;
      const target = fighters.find((f) => f.side !== s.side && s.x >= f.x && s.x <= f.x + HEAD);
      if (target) { target.hit = 8; for (let k = 0; k < 5; k++) sparks.push({ x: s.x, y: s.y, dx: (k - 2) * .8, dy: -1 - (k % 2), life: 10 }); return false; }
      ctx.fillStyle = s.color; ctx.fillRect(Math.round(s.x), s.y, 3, 1);
      return s.x > 0 && s.x < W;
    });
    sparks = sparks.filter((p) => { p.x += p.dx; p.y += p.dy; p.dy += .25; ctx.fillStyle = p.life % 2 ? '#f2c230' : '#ffffff'; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); return --p.life > 0; });
  };
  if (still) { fighters.forEach((f) => f.img.addEventListener('load', () => draw(0))); draw(0); return; }
  let t = 0, last = 0, visible = true;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(battle);
  const loop = (now) => { if (visible && now - last > 33) { last = now; draw(t++); } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});

