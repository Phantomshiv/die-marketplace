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
(() => {
  // Scène animée : chaque personnage choisi passe à son tour sur le devant ; immobile si le visiteur réduit les animations.
  document.querySelectorAll('[data-scene]').forEach((stage) => {
    const actors = [...stage.children];
    if (actors.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let current = -1;
    const next = () => {
      if (stage.matches(':hover, :focus-within')) return;
      actors[current]?.classList.remove('is-on');
      current = (current + 1) % actors.length;
      actors[current].classList.add('is-on');
      if (stage.scrollWidth > stage.clientWidth) stage.scrollTo({ left: actors[current].offsetLeft - (stage.clientWidth - actors[current].offsetWidth) / 2, behavior: 'smooth' });
    };
    stage.classList.add('is-live');
    setTimeout(next, 900);
    setInterval(next, 2800);
  });
})();
