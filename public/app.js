(function () {
  var TK = 'kcal-token';
  var token = null;
  try { token = localStorage.getItem(TK); } catch (e) {}
  var $ = function (id) { return document.getElementById(id); };
  var goal = 2000, entries = [], cur = iso(new Date());

  function iso(d) { var m = d.getMonth() + 1, day = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day; }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); }

  function api(method, url, body) {
    var h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(url, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      if (r.status === 204) return {};
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && token && url.indexOf('/api/login') < 0) { logout(); }
        if (!r.ok) throw new Error(j.error || 'Помилка ' + r.status);
        return j;
      });
    });
  }

  function setToken(t) { token = t; try { if (t) localStorage.setItem(TK, t); else localStorage.removeItem(TK); } catch (e) {} }
  function logout() { setToken(null); entries = []; show(false); }
  function show(on) { $('auth').classList.toggle('hidden', on); $('app').classList.toggle('hidden', !on); }

  function start() {
    api('GET', '/api/me').then(function (u) {
      goal = u.goal; $('who').textContent = u.email; show(true); load();
    }).catch(function () { show(false); });
  }

  function load() {
    return api('GET', '/api/entries?from=' + addDays(cur, -6) + '&to=' + cur).then(function (r) { entries = r; render(); })
      .catch(function (e) { $('err').textContent = e.message; });
  }

  function sum(day) { return entries.filter(function (e) { return e.date === day; }).reduce(function (a, e) { return a + e.kcal; }, 0); }

  function render() {
    $('date').value = cur; $('goal').value = goal;
    var items = entries.filter(function (e) { return e.date === cur; }), t = sum(cur), g = goal;
    $('total').textContent = t + ' ккал';
    var diff = g - t;
    $('left').textContent = diff >= 0 ? 'Залишилось ' + diff + ' ккал' : 'Понад ціль на ' + (-diff) + ' ккал';
    var arc = $('arc');
    arc.style.strokeDashoffset = 314.16 * (1 - Math.min(t / g, 1));
    arc.style.stroke = t > g ? 'var(--over)' : 'var(--accent)';

    var ul = $('list'); ul.innerHTML = '';
    if (!items.length) { var em = document.createElement('div'); em.className = 'empty'; em.textContent = 'Поки порожньо. Додайте перший прийом їжі.'; ul.appendChild(em); }
    items.forEach(function (it) {
      var li = document.createElement('li');
      var n = document.createElement('span'); n.className = 'n'; n.textContent = it.name;
      var m = document.createElement('span'); m.className = 'muted'; m.textContent = it.meal;
      var k = document.createElement('strong'); k.textContent = it.kcal;
      var b = document.createElement('button'); b.textContent = '×'; b.setAttribute('aria-label', 'Видалити ' + it.name);
      b.onclick = function () {
        api('DELETE', '/api/entries/' + it.id).then(load).catch(function (e) { $('err').textContent = e.message; });
      };
      li.appendChild(n); li.appendChild(m); li.appendChild(k); li.appendChild(b); ul.appendChild(li);
    });

    var w = $('week'); w.innerHTML = '';
    var vals = [], max = g;
    for (var j = 6; j >= 0; j--) { var key = addDays(cur, -j), v = sum(key); vals.push([parse(key), v]); if (v > max) max = v; }
    vals.forEach(function (x) {
      var c = document.createElement('div');
      var bar = document.createElement('i'); bar.style.height = Math.round(x[1] / max * 60) + 'px';
      if (x[1] > g) bar.className = 'o';
      bar.title = x[1] + ' ккал';
      var l = document.createElement('span'); l.textContent = x[0].toLocaleDateString('uk-UA', { weekday: 'short' });
      c.appendChild(bar); c.appendChild(l); w.appendChild(c);
    });
  }

  function authenticate(path) {
    $('aerr').textContent = '';
    api('POST', path, { email: $('email').value, password: $('pw').value }).then(function (r) {
      setToken(r.token); $('pw').value = ''; start();
    }).catch(function (e) { $('aerr').textContent = e.message; });
  }
  $('af').onsubmit = function (e) { e.preventDefault(); authenticate('/api/login'); };
  $('reg').onclick = function () { authenticate('/api/register'); };
  $('logout').onclick = logout;

  $('prev').onclick = function () { cur = addDays(cur, -1); load(); };
  $('next').onclick = function () { cur = addDays(cur, 1); load(); };
  $('date').onchange = function () { if (this.value) { cur = this.value; load(); } };
  $('goal').onchange = function () {
    api('PUT', '/api/goal', { goal: +this.value }).then(function (r) { goal = r.goal; $('err').textContent = ''; render(); })
      .catch(function (e) { $('err').textContent = e.message; render(); });
  };
  $('f').onsubmit = function (e) {
    e.preventDefault();
    $('err').textContent = '';
    api('POST', '/api/entries', { date: cur, name: $('name').value, meal: $('meal').value, kcal: +$('kcal').value }).then(function () {
      $('name').value = ''; $('kcal').value = ''; $('name').focus(); return load();
    }).catch(function (e) { $('err').textContent = e.message; });
  };

  if (token) start(); else show(false);
})();
