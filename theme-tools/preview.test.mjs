import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { server } from './preview.mjs';

let origin;
before(async () => { await new Promise((resolve) => server.listen(0,'127.0.0.1',resolve)); origin=`http://127.0.0.1:${server.address().port}`; });
after(() => new Promise((resolve) => server.close(resolve)));
const get = (path, options) => fetch(origin + path, options);
test('real Liquid templates render the homepage, product, content, search and 404', async () => {
  for (const [path,expected] of [['/','De vieux objets.'],['/products/game-boy-color-jaune','La fiche d’expertise'],['/pages/notre-histoire','Moins de neuf.'],['/pages/contact','aucun message'],['/search?q=Nintendo','résultats']]) {
    const response=await get(path); assert.equal(response.status,200,path); const html=await response.text(); assert.ok(html.includes(expected),path); assert.ok(html.includes('DÉMONSTRATION')); assert.ok(!html.includes('{%'),path);
  }
  assert.equal((await get('/not-a-page')).status,404);
});
test('combined facets, active chips, prices and empty states survive rendering', async () => {
  const response=await get('/collections/all?filter.p.m.retro.plateforme=Game+Boy&filter.v.price.lte=50&sort_by=price-ascending');
  assert.equal(response.status,200); const html=await response.text();
  assert.ok(html.includes('1 pièce à découvrir')); assert.ok(html.includes('Game Boy — À restaurer')); assert.ok(!html.includes('Game Boy Classic — Gris')); assert.ok(html.includes('filter-chip'));
  const empty=await (await get('/collections/all?filter.v.price.lte=1')).text(); assert.ok(empty.includes('Pas de pépite dans ce coin'));
});
test('sorting produces ascending product order and search finds exact SKU safely', async () => {
  const html=await (await get('/collections/all?sort_by=price-ascending')).text();
  assert.ok(html.indexOf('aria-label="PlayStation — Pour pièces"') < html.indexOf('aria-label="Dreamcast — PAL"'));
  const result=await (await get('/search/suggest.json?q=DIE-CON-2612-0001')).json(); assert.equal(result.resources.results.products.length,1); assert.equal(result.resources.results.products[0].price,'89.90');
  const escaped=await (await get('/search?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E')).text(); assert.ok(!escaped.includes('<script>alert(1)</script>')); assert.ok(escaped.includes('&lt;script&gt;'));
});
test('single-item cart rejects sold stock, deduplicates and isolates sessions', async () => {
  const first=await get('/cart.js'); const cookie=first.headers.get('set-cookie').split(';')[0];
  const post=(path,data) => get(path,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const added=await (await post('/cart/add.js',{id:1001,quantity:1})).json(); assert.equal(added.item_count,1); assert.equal(added.total_price,8990);
  const duplicate=await (await post('/cart/add.js',{id:1001,quantity:1})).json(); assert.equal(duplicate.item_count,1); assert.equal(duplicate.items[0].quantity,1);
  assert.equal((await post('/cart/add.js',{id:1008,quantity:1})).status,422);
  assert.equal((await (await get('/cart.js')).json()).item_count,0);
  const removed=await (await post('/cart/change.js',{id:'1001',quantity:0})).json(); assert.equal(removed.total_price,0);
});
test('browser multipart product form is accepted with its condition property', async () => {
  const first=await get('/cart.js'); const cookie=first.headers.get('set-cookie').split(';')[0];
  const form=new FormData(); form.set('id','1001'); form.set('quantity','1'); form.set('properties[État]','Très bon état');
  const response=await get('/cart/add.js',{method:'POST',headers:{Cookie:cookie},body:form});
  assert.equal(response.status,200); const cart=await response.json(); assert.equal(cart.total_price,8990); assert.equal(cart.items[0].properties['État'],'Très bon état');
});
test('demo cart cookies cannot accompany a cross-site navigation', async () => {
  const response=await get('/cart.js'); assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
});
test('malformed request metadata is rejected without stopping the server', async () => {
  const status=await new Promise((resolve,reject) => { const req=httpRequest({hostname:'127.0.0.1',port:server.address().port,path:'/',headers:{Host:'['}},(res) => { res.resume(); resolve(res.statusCode); }); req.on('error',reject); req.end(); });
  assert.equal(status,400); assert.equal((await get('/cart.js')).status,200);
});
test('visitor input is never evaluated as Liquid source by the layout', async () => {
  const payload='{{ 7 | times: 7 }}';
  const html=await (await get(`/search?q=${encodeURIComponent(payload)}`)).text();
  assert.ok(html.includes('value="{{ 7 | times: 7 }}"')); assert.ok(!html.includes('value="49"'));
});
test('structured data has a numeric EUR offer and does not mistake mint for new', async () => {
  const html=await (await get('/products/game-boy-color-collection')).text();
  const json=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(json.offers.priceCurrency,'EUR'); assert.equal(json.offers.price,109.9); assert.equal(json.offers.itemCondition,'https://schema.org/UsedCondition');
  const sold=await (await get('/products/dreamcast-vendue')).text(); assert.ok(sold.includes('Cette pièce est vendue')); assert.ok(sold.includes('OutOfStock'));
  const checkout=await (await get('/checkout')).text(); assert.ok(checkout.includes('Aucun achat ni débit')); assert.ok(checkout.includes('<title>Paiement — Démonstration')); assert.ok(!checkout.includes('name="card_number"'));
});
