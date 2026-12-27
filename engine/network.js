// Mehrspieler: verbindet Spieler eines Raums über den mitgelieferten Server.
// Der Server leitet nur weiter; jeder Rechner simuliert seine eigene Figur.
export class Network {
  constructor() {
    this.socket = null;
    this.id = 0;
    this.name = 'Spieler';
    this.players = new Set();
    this.listeners = new Set();
  }

  get connected() { return this.socket?.readyState === 1 && this.id > 0; }

  // Erfüllt sich, sobald der Server die eigene Nummer geschickt hat.
  connect(url, room, name) {
    this.close();
    this.name = name;
    return new Promise((resolve, reject) => {
      const s = this.socket = new WebSocket(`${url}?raum=${encodeURIComponent(room)}`);
      s.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.typ === 'hallo') { this.id = m.id; this.players = new Set(m.andere); resolve(this); return; }
        if (m.typ === 'neu') this.players.add(m.id);
        if (m.typ === 'weg') this.players.delete(m.id);
        this.emit(m);
      };
      s.onerror = () => reject(new Error('Keine Verbindung zum Mehrspieler-Server'));
      s.onclose = () => {
        if (this.socket !== s) return;
        for (const id of this.players) this.emit({ typ: 'weg', id });
        this.players.clear();
        this.id = 0;
        this.emit({ typ: 'getrennt' });
        reject(new Error('Der Server hat die Verbindung abgelehnt'));
      };
    });
  }

  // Nachrichten: {typ: 'neu'|'weg', id}, {typ: 'getrennt'} oder {typ: 'daten', id, art, daten}
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(m) { for (const fn of [...this.listeners]) fn(m); }

  send(art, daten) {
    if (this.connected && this.socket.bufferedAmount < 65536) this.socket.send(JSON.stringify({ art, daten }));
  }

  close() {
    const s = this.socket;
    this.socket = null;
    this.id = 0;
    this.players.clear();
    s?.close();
  }
}
