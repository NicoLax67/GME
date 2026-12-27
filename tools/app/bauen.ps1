# Baut GME.exe mit dem Compiler, der zu Windows gehoert. Aufruf: powershell -ExecutionPolicy Bypass -File tools\app\bauen.ps1
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
Add-Type -AssemblyName System.Drawing

# Symbol: ein Bauwuerfel vor Abendhimmel
function New-Logo([int]$n) {
  $b = New-Object Drawing.Bitmap $n, $n
  $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'
  $f = $n / 256.0; $r = 56 * $f; $m = $n - 1
  $p = New-Object Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, $r * 2, $r * 2, 180, 90); $p.AddArc($m - $r * 2, 0, $r * 2, $r * 2, 270, 90); $p.AddArc($m - $r * 2, $m - $r * 2, $r * 2, $r * 2, 0, 90); $p.AddArc(0, $m - $r * 2, $r * 2, $r * 2, 90, 90); $p.CloseFigure()
  $sky = New-Object Drawing.Drawing2D.LinearGradientBrush ([Drawing.PointF]::new(0, 0)), ([Drawing.PointF]::new(0, $n)), ([Drawing.Color]::FromArgb(43, 29, 92)), ([Drawing.Color]::FromArgb(236, 122, 84))
  $g.FillPath($sky, $p)
  $face = { param($hex, $xy) $pts = for ($i = 0; $i -lt $xy.Count; $i += 2) { [Drawing.PointF]::new($xy[$i] * $f, $xy[$i + 1] * $f) }; $g.FillPolygon((New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($hex))), [Drawing.PointF[]]$pts) }
  & $face '#9BF0DC' @(128, 46, 206, 88, 128, 130, 50, 88)
  & $face '#35B79C' @(50, 88, 128, 130, 128, 216, 50, 174)
  & $face '#1C7F73' @(206, 88, 128, 130, 128, 216, 206, 174)
  & $face '#FFF3D6' @(128, 68, 166, 88, 128, 108, 90, 88)
  $g.Dispose(); $b
}
$png = @(256, 64, 48, 32, 16) | ForEach-Object { $s = New-Object IO.MemoryStream; $l = New-Logo $_; $l.Save($s, [Drawing.Imaging.ImageFormat]::Png); , @($_, $s.ToArray()) }
$o = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $o
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$png.Count); $at = 6 + 16 * $png.Count
foreach ($e in $png) { $d = [byte]($e[0] % 256); $w.Write($d); $w.Write($d); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$e[1].Length); $w.Write([uint32]$at); $at += $e[1].Length }
foreach ($e in $png) { $w.Write([byte[]]$e[1]) }
[IO.File]::WriteAllBytes("$root\app\gme.ico", $o.ToArray())
(New-Logo 512).Save("$root\app\handy.png", [Drawing.Imaging.ImageFormat]::Png)

& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /codepage:65001 "/win32icon:$root\app\gme.ico" "/out:$root\GME.exe" /r:System.Windows.Forms.dll "$PSScriptRoot\GME.cs"
if ($LASTEXITCODE) { throw 'GME.exe wurde nicht gebaut' }
"GME.exe: $([math]::Round((Get-Item "$root\GME.exe").Length / 1KB)) KB"
