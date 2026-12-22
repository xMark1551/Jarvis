// PowerShell snippets used by the mouse and keyboard helper (Windows only).

export const PS_HEAD = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class W {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, int e);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, int e);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
}
"@
try { if (-not [W]::SetProcessDpiAwarenessContext([IntPtr](-4))) { [void][W]::SetProcessDPIAware() } } catch { [void][W]::SetProcessDPIAware() }
function Pos { $p = New-Object W+POINT; [void][W]::GetCursorPos([ref]$p); return $p }
function Guard($ex, $ey) {
  $p = Pos
  if ($p.X -le 1 -and $p.Y -le 1) { Write-Output 'Stopped: the mouse is in the top-left corner.'; exit 9 }
  if ($ex -ne $null -and ([Math]::Abs($p.X - $ex) -gt 60 -or [Math]::Abs($p.Y - $ey) -gt 60)) { Write-Output 'Stopped: you moved the mouse.'; exit 9 }
}
function Glide($tx, $ty) {
  $p = Pos; $sx = $p.X; $sy = $p.Y
  $d = [Math]::Sqrt(($tx-$sx)*($tx-$sx) + ($ty-$sy)*($ty-$sy))
  $n = [Math]::Max(15, [Math]::Min(70, [int]($d / 12)))
  $ex = $sx; $ey = $sy
  for ($i = 1; $i -le $n; $i++) {
    Guard $ex $ey
    $t = $i / $n; $e = $t*$t*(3 - 2*$t)
    $ex = [int]($sx + ($tx-$sx)*$e); $ey = [int]($sy + ($ty-$sy)*$e)
    [void][W]::SetCursorPos($ex, $ey)
    Start-Sleep -Milliseconds 14
  }
}
function Click($btn) {
  if ($btn -eq 'right') { [W]::mouse_event(8,0,0,0,0); [W]::mouse_event(16,0,0,0,0) }
  else { [W]::mouse_event(2,0,0,0,0); [W]::mouse_event(4,0,0,0,0) }
}
`;

export const UIA = String.raw`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$AE = [System.Windows.Automation.AutomationElement]
function TopWindows { $AE::RootElement.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Window' -and $_.Current.Name -and $_.Current.Name -ne 'Program Manager' } }
function FindWin($n) {
  $n = $n.ToLower()
  $c = @(TopWindows | Where-Object { $_.Current.Name.ToLower().Contains($n) })
  if ($c.Count -eq 0) { Write-Output ('No open window matches ' + $n); exit 1 }
  return $c[0]
}
function Focus($w) {
  $h = [IntPtr]$w.Current.NativeWindowHandle
  [void][W]::ShowWindow($h, 9)
  [W]::keybd_event(0x12, 0, 0, 0); [W]::keybd_event(0x12, 0, 2, 0)
  [void][W]::SetForegroundWindow($h)
  Start-Sleep -Milliseconds 500
}
function Target {
  if ($env:JW) { $w = FindWin $env:JW; Focus $w; return $w }
  return $AE::FromHandle([W]::GetForegroundWindow())
}
function Clickables($w) {
  $ok = 'Button','MenuItem','Hyperlink','TabItem','ListItem','CheckBox','RadioButton','Edit','ComboBox','TreeItem','SplitButton'
  $cond = New-Object System.Windows.Automation.PropertyCondition($AE::IsOffscreenProperty, $false)
  foreach ($e in $w.FindAll('Descendants', $cond)) {
    $c = $e.Current
    if (-not $c.Name -or -not $c.IsEnabled) { continue }
    $t = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
    if ($ok -notcontains $t) { continue }
    $r = $c.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -lt 2) { continue }
    [pscustomobject]@{ Type = $t; Name = $c.Name; X = [int]($r.X + $r.Width / 2); Y = [int]($r.Y + $r.Height / 2) }
  }
}
`;
