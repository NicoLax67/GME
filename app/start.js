// Startbildschirm der App
const $ = (id) => document.getElementById(id);
const tile = (href, title, text, picture) => {
  const a = document.createElement('a'), b = document.createElement('b'), s = document.createElement('span');
  a.href = href; b.textContent = title; s.append(b, text);
  if (picture) { const i = document.createElement('img'); i.src = `/web/bilder/${picture}.jpg`; i.alt = ''; a.append(i); }
  a.append(s);
  return a;
};
sessionStorage.setItem('gme-app', '1');
$('spiele').append(
  tile('/play.html?vorlage=nebelring&app', 'Nebelring', 'Battle Royale gegen Bots', 'gleiter'),
  tile('/play.html?vorlage=insel&app', 'Kristallinsel', 'Erkunden, Auto und Boot fahren', 'auto'),
  tile('/play.html?vorlage=neon-drift&app', 'Neon Drift', 'Kugelrennen auf Zeit', 'neon-drift'),
  tile('/play.html?vorlage=wasserlabor&app', 'Wasser-Labor', 'Dammbruch, Wasserfall, freies Bauen', 'wasserlabor'),
  tile('/play.html?vorlage=mein-spiel&app', 'Mein Spiel', 'Deine Datei zum Umbauen', 'mein-spiel'),
);
$('werkzeuge').append(
  tile('/index.html', 'Editor', 'Eigene Welten und Spiele bauen'),
  tile('/play.html?vorlage=sternbruch&handy&app', 'Aufs Handy streamen', 'Sternbruch auf dem Handy spielen'),
);
$('voll').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
const names = await (await fetch('/api/szenen')).json().catch(() => []);
$('eigeneTitel').hidden = !names.length;
$('eigene').append(...names.map((n) => tile(`/play.html?szene=${encodeURIComponent(n)}&app`, n, 'Spielen')));
