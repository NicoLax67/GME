// GME.exe: startet den lokalen Server unsichtbar und zeigt die Engine in einem eigenen Fenster.
// Beim Schließen des Fensters endet auch der Server. Bauen: tools\app\bauen.ps1
// Das Fenster zeichnet die Edge-Laufzeit, die zu Windows gehört (sonst Chrome), mit eigenem Profil.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("GME")]
[assembly: AssemblyProduct("GME")]
[assembly: AssemblyDescription("GME Game-Engine")]
[assembly: AssemblyVersion("0.4.0.0")]

static class Program {
  static int port = 5178;

  static string Answer() {
    try {
      var q = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/netz");
      q.Timeout = 700; q.Proxy = null;
      using (var a = q.GetResponse()) using (var r = new StreamReader(a.GetResponseStream())) return r.ReadToEnd();
    } catch { return null; }
  }

  static string Find(params string[] paths) {
    foreach (var p in paths) if (File.Exists(p)) return p;
    return null;
  }

  static string Browser() {
    string a = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), b = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), c = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    const string edge = @"Microsoft\Edge\Application\msedge.exe", chrome = @"Google\Chrome\Application\chrome.exe";
    return Find(Path.Combine(a, edge), Path.Combine(b, edge), Path.Combine(b, chrome), Path.Combine(a, chrome), Path.Combine(c, chrome));
  }

  static string Node(string root) {
    var own = Find(Path.Combine(root, "node.exe"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"));
    if (own != null) return own;
    foreach (var d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
      try { var p = Path.Combine(d.Trim('"', ' '), "node.exe"); if (File.Exists(p)) return p; } catch (ArgumentException) { }
    }
    return null;
  }

  static void Say(string text) { MessageBox.Show(text, "GME", MessageBoxButtons.OK, MessageBoxIcon.Information); }

  [STAThread]
  static void Main(string[] args) {
    string root = AppDomain.CurrentDomain.BaseDirectory, mode = args.Length > 0 ? args[0].ToLowerInvariant() : "";
    int wanted;
    if (int.TryParse(Environment.GetEnvironmentVariable("PORT"), out wanted) && wanted > 0) port = wanted;
    Process server = null;
    try {
      var net = Answer();
      if (net == null || !net.Contains("adressen")) {
        var node = Node(root);
        if (node == null) { Say("Node.js fehlt. Installiere es von nodejs.org und starte GME danach neu."); return; }
        if (!File.Exists(Path.Combine(root, "server.mjs"))) { Say("server.mjs fehlt. GME.exe muss im GME-Ordner bleiben."); return; }
        var info = new ProcessStartInfo(node, "server.mjs") { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
        if (mode == "mehrspieler") info.EnvironmentVariables["GME_LAN"] = "1";
        server = Process.Start(info);
        for (int i = 0; i < 60 && (net = Answer()) == null && !server.HasExited; i++) Thread.Sleep(100);
        if (net == null) { Say("GME konnte nicht starten. Vielleicht belegt ein anderes Programm den Port " + port + "."); return; }
      } else if (mode == "mehrspieler" && !net.Contains("\"lan\":true")) { Say("GME läuft schon ohne Mehrspieler. Schließe das Fenster und starte es dann neu."); return; }

      string url = "http://localhost:" + port + (mode == "handy" ? "/play.html?vorlage=sternbruch&handy&app" : "/app.html"), browser = Browser();
      if (browser == null) { Process.Start(url); Say("Weder Edge noch Chrome gefunden, GME läuft deshalb im Standardbrowser. Mit OK beendest du GME."); return; }
      string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GME", "Fenster");
      Directory.CreateDirectory(profile);
      // Das Spiel läuft weiter, auch wenn das Fenster verdeckt ist: wichtig beim Streamen aufs Handy.
      var window = Process.Start(new ProcessStartInfo(browser, "--app=\"" + url + "\" --user-data-dir=\"" + profile + "\" --start-maximized --no-first-run --no-default-browser-check --disable-background-mode --disable-sync --force_high_performance_gpu --autoplay-policy=no-user-gesture-required --disable-renderer-backgrounding --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-features=msEdgeSidebarV2,msUndersideButton,Translate") { UseShellExecute = false });
      window.WaitForExit();
    } catch (Exception e) {
      Say("GME wurde unerwartet beendet: " + e.Message);
    } finally {
      try { if (server != null && !server.HasExited) server.Kill(); } catch (InvalidOperationException) { }
    }
  }
}
